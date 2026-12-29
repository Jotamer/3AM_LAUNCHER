// RAM y argumentos, tema, foto de perfil y solicitudes de cuenta
const { app, ipcMain, dialog, nativeImage } = require("electron");
const os = require("os");
const cfg = require("../../config.json");
const store = require("../store");
const { parseJvmArgs } = require("../jvm");
const THEMES = require("../../renderer/themes");
const path = require("path");
const fs = require("fs");
const api = require("../api");
const { S, fail } = require("./estado");
const cuentas = require("./cuentas");

// ---- Ajustes de RAM y argumentos de la JVM
// Hay unos GLOBALES (Opciones > Configuración de instalaciones) y cada instancia puede tener los suyos (su engranaje).
// Una instancia usa los globales en todo lo que el jugador no cambió en su engranaje.
const parseMem = (v, fallbackMb) => {
  const m = /^(\d+(?:\.\d+)?)\s*([GM])$/i.exec(String(v || "").trim());
  return m ? Math.round(Number(m[1]) * (m[2].toUpperCase() === "G" ? 1024 : 1)) : fallbackMb;
};
const systemMb = () => Math.floor(os.totalmem() / 1048576);
const DEFAULT_RAM_MB = () => Math.min(parseMem(cfg.memory, 4096), systemMb());
const MIN_RAM_MB = 1024;
const clampRam = (mb) => Math.min(Math.max(mb, MIN_RAM_MB), systemMb());
const ramLimits = () => ({ minMb: MIN_RAM_MB, maxMb: systemMb() });

function readGlobal() {
  const g = store.readJson("launcher.json", {}).globalSettings || {};
  return { ramMb: Number.isInteger(g.ramMb) ? clampRam(g.ramMb) : DEFAULT_RAM_MB(), jvmArgs: typeof g.jvmArgs === "string" ? g.jvmArgs : "" };
}

// Lo que la instancia cambió por su cuenta: solo existen las claves que difieren de los globales.
function readOverride(code) {
  const s = store.readJson("settings.json", {})[String(code)] || {};
  const o = {};
  if (Number.isInteger(s.ramMb)) o.ramMb = s.ramMb;
  if (typeof s.jvmArgs === "string") o.jvmArgs = s.jvmArgs;
  if (!s.v) {   // guardado por una versión anterior (guardaba los dos campos juntos): lo que quedó igual al valor de antes no cuenta como cambio
    if (o.ramMb === DEFAULT_RAM_MB()) delete o.ramMb;
    if (o.jvmArgs === "") delete o.jvmArgs;
  }
  return o;
}

// Casillas de cada instancia (no tienen versión global); solo se guarda lo que difiere de estos valores
const FLAGS = { maximize: false, hideLauncher: false, showLauncher: true };
function readFlags(code) {
  const s = store.readJson("settings.json", {})[String(code)] || {};
  return Object.fromEntries(Object.entries(FLAGS).map(([k, d]) => [k, typeof s[k] === "boolean" ? s[k] : d]));
}

function getSettings(code) {
  const g = readGlobal(), o = readOverride(code);
  return {
    ...readFlags(code),
    ramMb: "ramMb" in o ? clampRam(o.ramMb) : g.ramMb,
    jvmArgs: "jvmArgs" in o ? o.jvmArgs : g.jvmArgs,
    custom: { ramMb: "ramMb" in o, jvmArgs: "jvmArgs" in o },
  };
}

function validateSettings(ramMb, jvmArgs) {
  ramMb = Math.round(Number(ramMb));
  if (!Number.isFinite(ramMb) || ramMb < MIN_RAM_MB || ramMb > systemMb()) {
    return { error: `La memoria debe estar entre ${MIN_RAM_MB / 1024} GB y ${(systemMb() / 1024).toFixed(1)} GB (la RAM de tu equipo).` };
  }
  const p = parseJvmArgs(jvmArgs);
  if (p.error) return { error: p.error };
  // Se guarda lo que escribió el jugador (con sus comillas), en una sola línea
  return { ramMb, jvmArgs: String(jvmArgs || "").trim().replace(/\s*[\r\n]+\s*/g, " ") };
}

// Ajustes de una instancia (engranaje). "defaults" = los globales: es lo que restaura el botón Restaurar.
ipcMain.handle("settings:get", (_e, { code }) => ({ ok: true, settings: getSettings(code), defaults: readGlobal(), limits: ramLimits() }));

// Cada cambio se guarda por separado: solo llega lo que el jugador tocó. reset = volver a usar el global.
ipcMain.handle("settings:set", (_e, { code, ramMb, jvmArgs, reset, ...flags }) => {
  const g = readGlobal(), o = readOverride(code), saved = readFlags(code);
  const given = { ramMb, jvmArgs };
  for (const k of Object.keys(given)) {
    if (given[k] === undefined) continue;
    const v = validateSettings(k === "ramMb" ? given[k] : g.ramMb, k === "jvmArgs" ? given[k] : "");
    if (v.error) return { ok: false, error: v.error };
    if (v[k] !== g[k]) o[k] = v[k]; else delete o[k];     // igual al global = sigue al global
  }
  if (reset === "ramMb" || reset === "jvmArgs") delete o[reset];
  for (const [k, d] of Object.entries(FLAGS)) {
    const value = typeof flags[k] === "boolean" ? flags[k] : saved[k];
    if (value !== d) o[k] = value;
  }
  const all = store.readJson("settings.json", {});
  if (Object.keys(o).length) all[String(code)] = { v: 2, ...o }; else delete all[String(code)];
  store.writeJson("settings.json", all);
  return { ok: true, settings: getSettings(code) };
});

// Ajustes globales (valen para todas las instancias que no tengan los suyos)
ipcMain.handle("globalSettings:get", () => ({ ok: true, settings: readGlobal(), defaults: { ramMb: DEFAULT_RAM_MB(), jvmArgs: "" }, limits: ramLimits() }));

ipcMain.handle("globalSettings:set", (_e, { ramMb, jvmArgs }) => {
  const v = validateSettings(ramMb, jvmArgs);
  if (v.error) return { ok: false, error: v.error };
  const all = store.readJson("launcher.json", {});
  all.globalSettings = { ramMb: v.ramMb, jvmArgs: v.jvmArgs };
  store.writeJson("launcher.json", all);
  return { ok: true, settings: readGlobal() };
});

// ---- Tema de colores y logo (se guarda en este equipo)
const readTheme = () => THEMES.sanitize(store.readJson("launcher.json", {}).theme);
function applyWindowTheme() {
  if (!S.win) return;
  const t = THEMES.resolve(readTheme());
  try { S.win.setBackgroundColor(t.colors.bg); } catch {}
  try { S.win.setIcon(nativeImage.createFromPath(path.join(__dirname, "..", "..", "renderer", "logos", THEMES.LOGOS[t.logo].file))); } catch {}
}
ipcMain.on("theme:boot", (e) => { e.returnValue = readTheme(); });   // lectura síncrona: el tema se aplica antes del primer dibujo
ipcMain.handle("theme:set", (_e, saved) => {
  const clean = THEMES.sanitize(saved);
  const all = store.readJson("launcher.json", {});
  all.theme = clean; store.writeJson("launcher.json", all);
  applyWindowTheme();
  return { ok: true, theme: clean };
});

// ---- Foto de perfil: la imagen se recorta al centro (cuadrada), se reduce a 256x256 y se envía como PNG
ipcMain.handle("avatar:pick", async () => {
  const r = await dialog.showOpenDialog(S.win, { title: "Elige tu foto de perfil", properties: ["openFile"], filters: [{ name: "Imágenes", extensions: ["png", "jpg", "jpeg"] }] });
  if (r.canceled || !r.filePaths[0]) return { ok: true, canceled: true };
  return { ok: true, path: r.filePaths[0], name: path.basename(r.filePaths[0]) };
});
ipcMain.handle("avatar:set", async (_e, { path: p }) => {
  try {
    if (typeof p !== "string" || !fs.statSync(p).isFile()) return { ok: false, error: "No se encontró el archivo." };
    if (fs.statSync(p).size > 20 * 1024 * 1024) return { ok: false, error: "La imagen pesa demasiado (máximo 20 MB)." };
    const img = nativeImage.createFromPath(p);
    if (img.isEmpty()) return { ok: false, error: "No se pudo leer la imagen. Usa un archivo PNG o JPG." };
    const { width, height } = img.getSize(), s = Math.min(width, height);
    const square = img.crop({ x: Math.floor((width - s) / 2), y: Math.floor((height - s) / 2), width: s, height: s });
    const png = square.resize({ width: 256, height: 256, quality: "best" }).toPNG();
    const r = await api.call("avatar", { method: "POST", body: { action: "set", image: png.toString("base64") } });
    return { ok: true, avatar_v: r.avatar_v, image: png.toString("base64") };
  } catch (e) { return fail(e); }
});
ipcMain.handle("avatar:get", async (_e, { id }) => {
  try { const r = await api.call("avatar", { method: "POST", body: { action: "get", id } }); return { ok: true, image: r.image, avatar_v: r.avatar_v }; } catch (e) { return fail(e); }
});
// La foto de cada cuenta guardada se recuerda en este equipo para mostrarla en la pantalla de inicio de sesión
ipcMain.handle("accounts:setAvatar", (_e, { id, dataUrl }) => {
  const a = cuentas.readAcc(), x = a.list.find((y) => y.id === id);
  if (!x) return { ok: false };
  if (typeof dataUrl === "string" && dataUrl.startsWith("data:image/png;base64,") && dataUrl.length < 120000) x.avatar = dataUrl; else delete x.avatar;
  cuentas.writeAcc(a); return { ok: true };
});

// ---- Solicitar cuenta / restaurar cuenta (desde el inicio de sesión: todavía no hay sesión)
ipcMain.handle("request:account", async (_e, { kind, username, discord }) => {
  try { return { ok: true, ...(await api.call("requests", { method: "POST", body: { kind, username, discord } })) }; } catch (e) { return fail(e); }
});
ipcMain.handle("app:version", () => app.getVersion());

Object.assign(module.exports, { getSettings, readTheme });
