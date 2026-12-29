// Presencia, soporte, consola del juego y registro de cambios
const { ipcMain, shell } = require("electron");
const api = require("../api");
const log = require("../log");
const path = require("path");
const fs = require("fs");
const installs = require("../installs");
const { S, send, fail } = require("./estado");
const catalogo = require("./catalogo");

// ---- Inicio: usuarios conectados e instancia destacada
ipcMain.handle("presence", async () => {
  try { return { ok: true, ...(await api.call("presence", { method: "POST", body: { action: "ping" } })) }; } catch (e) { return fail(e); }
});
ipcMain.handle("featured:set", async (_e, { code }) => {
  try { return { ok: true, ...(await api.call("featured", { method: "POST", body: { code } })) }; } catch (e) { return fail(e); }
});

// ---- Contacto a los administradores (el backend comprueba el rol en cada llamada)
// Registros para adjuntar a un reporte de bugs: el del juego y el del launcher (sin tokens ni rutas personales)
function lastLog() {
  const game = S.glog.lines.map((l) => l.s).join("\n").slice(-28000);
  const own = log.tail(11000);
  return log.clean([game && `===== Juego =====\n${game}`, own && `===== Launcher =====\n${own}`].filter(Boolean).join("\n\n"));
}

ipcMain.handle("support", async (_e, body) => {
  if (body && body.action === "send") {
    const { attachLog, ...rest } = body;
    body = attachLog ? { ...rest, log: lastLog() } : rest;
  }
  try { return { ok: true, ...(await api.call("support", { method: "POST", body })) }; } catch (e) { return fail(e); }
});

// ---- Consola de Minecraft: la salida del juego se guarda en memoria (últimas líneas) y se envía en vivo a la interfaz
const GLOG_MAX = 5000;

function glogStart(code) {
  clearTimeout(S.glog.timer); clearTimeout(S.glog.pendTimer);
  S.glog = { code: Number(code), lines: [], dropped: 0, pend: "", queue: [], timer: null, pendTimer: null };
}
function glogFlush() {
  const g = S.glog; g.timer = null;
  if (!g.queue.length) return;
  const lines = g.queue; g.queue = [];
  send("game-log", { code: g.code, from: g.dropped + g.lines.length - lines.length, lines });   // from = posición absoluta de la primera línea
}
function glogPush(g, k, list) {
  for (const s of list) { const l = { k, s }; g.lines.push(l); g.queue.push(l); }
  if (g.lines.length > GLOG_MAX) { const n = g.lines.length - GLOG_MAX; g.lines.splice(0, n); g.dropped += n; }
  if (!g.timer) g.timer = setTimeout(glogFlush, 120);   // se envían en lotes para no saturar la interfaz
}
function glogAdd(k, text) {
  const g = S.glog; if (g.code === null) return;
  if (k === "l") { const p = text.split(/\r?\n/); if (p[p.length - 1] === "") p.pop(); return glogPush(g, "l", p); }
  const p = (g.pend + text).split(/\r?\n/);
  g.pend = p.pop();                       // lo último puede ser una línea a medias: espera al resto
  clearTimeout(g.pendTimer);
  if (g.pend) g.pendTimer = setTimeout(() => { const r = g.pend; g.pend = ""; if (r) glogPush(g, "g", [r]); }, 500);
  if (p.length) glogPush(g, "g", p);
}
function glogEnd() {
  const g = S.glog; clearTimeout(g.pendTimer);
  if (g.pend) { glogPush(g, "g", [g.pend]); g.pend = ""; }
  clearTimeout(g.timer); glogFlush();
  send("game-log", { code: g.code, from: g.dropped + g.lines.length, lines: [], ended: true });
}

// Lo que ve el botón de consola: la sesión en curso, la última sesión, o (si no hay) logs/latest.log de la instancia
ipcMain.handle("game:log", (_e, { code, versionId }) => {
  const n = Number(code);
  if (!Number.isInteger(n) || n < 1) return { ok: false, error: "Instancia inválida." };
  if (S.glog.code === n) return { ok: true, state: S.playing && S.playingCode === n ? "live" : "last", lines: S.glog.lines, next: S.glog.dropped + S.glog.lines.length };
  try {
    const f = path.join(catalogo.installedDir(n, versionId), "logs", "latest.log");
    const size = fs.statSync(f).size, MAX = 512 * 1024, fd = fs.openSync(f, "r");
    const buf = Buffer.alloc(Math.min(size, MAX));
    try { fs.readSync(fd, buf, 0, buf.length, size - buf.length); } finally { fs.closeSync(fd); }
    let lines = buf.toString("utf8").split(/\r?\n/);
    if (size > MAX) lines.shift();         // la primera línea quedó cortada
    if (lines[lines.length - 1] === "") lines.pop();
    lines = lines.slice(-GLOG_MAX);
    return { ok: true, state: "file", lines: lines.map((s) => ({ k: "g", s })), next: lines.length };
  } catch { return { ok: true, state: "none", lines: [], next: 0 }; }
});

// ---- Registro de cambios del modpack: cambiosModpack.md (va en la raíz del zip y queda en la carpeta de la instancia)
const CHANGELOG_FILE = "cambiosmodpack.md";
const findChangelog = (dir) => { try { return fs.readdirSync(dir).find((f) => f.toLowerCase() === CHANGELOG_FILE); } catch { return null; } };

// Al actualizar, el archivo de la versión anterior no se borra solo: si el modpack nuevo no trae el suyo, no debe verse el viejo.
function dropStaleChangelog(dir, since) {
  try {
    const f = findChangelog(dir);
    if (f && fs.statSync(path.join(dir, f)).mtimeMs < since - 2000) fs.rmSync(path.join(dir, f), { force: true });
  } catch {}
}

ipcMain.handle("instance:changelog", (_e, { code, versionId }) => {
  const n = Number(code);
  if (!Number.isInteger(n) || n < 1) return { ok: false, error: "Instancia inválida." };
  const found = installs.find(n, versionId);
  if (!found) return { ok: true, state: "notInstalled" };
  const dir = installs.dirOf(n, found.folder);
  const f = findChangelog(dir);
  if (!f) return { ok: true, state: "missing" };
  try {
    const file = path.join(dir, f);
    if (!fs.statSync(file).isFile()) return { ok: true, state: "missing" };
    const MAX = 512 * 1024;
    const buf = fs.readFileSync(file), text = buf.subarray(0, MAX).toString("utf8").replace(/^\uFEFF/, "");
    return text.trim() ? { ok: true, state: "ok", text, truncated: buf.length > MAX } : { ok: true, state: "missing" };
  } catch (e) { return fail(e); }
});

// Registro de cambios guardado en GitHub (no hace falta tener la instancia instalada)
ipcMain.handle("changelog:get", async (_e, { versionId }) => {
  try { return { ok: true, ...(await api.call("changelog", { method: "POST", body: { versionId } })) }; } catch (e) { return fail(e); }
});

// Los enlaces del registro de cambios se abren en el navegador (solo http/https)
ipcMain.handle("app:openUrl", async (_e, url) => {
  try { const u = new URL(String(url)); if (u.protocol === "https:" || u.protocol === "http:") await shell.openExternal(u.href); } catch {}
  return { ok: true };
});

Object.assign(module.exports, { glogStart, glogAdd, glogEnd, dropStaleChangelog });
