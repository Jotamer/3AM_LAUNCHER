// Catálogo, versiones instaladas y carpeta de instancias
const { ipcMain, dialog, shell } = require("electron");
const store = require("../store");
const installs = require("../installs");
const fs = require("fs");
const persist = require("../persist");
const game = require("../game");
const path = require("path");
const api = require("../api");
const { S, fail } = require("./estado");
const cuentas = require("./cuentas");

// ---- Catálogo e instalación
// Quita del equipo lo que ya no existe en el servidor (instancia borrada por un moderador).
// Solo actúa si el servidor envió la lista completa de códigos ("existing"), y nunca sobre la instancia en ejecución.
function cleanupDeleted(existing) {
  const settings = store.readJson("settings.json", {});
  const local = installs.codes().filter((c) => installs.list(c).length || fs.existsSync(persist.dataDir(c)));
  let changed = false;
  for (const code of new Set([...local, ...Object.keys(settings)])) {
    if (existing.includes(Number(code))) continue;
    if (S.playing && String(S.playingCode) === String(code)) continue;
    try { noteTrash(game.removeInstance(code)); }
    catch (e) { console.warn(`[Papelera] No se pudo mover la instancia ${code}:`, e.message); continue; }
    if (code in settings) { delete settings[code]; changed = true; }
  }
  if (changed) store.writeJson("settings.json", settings);
}

// Instancias apartadas que el jugador todavía no ha revisado
function noteTrash(item) {
  if (!item) return;
  const s = store.readJson("launcher.json", {});
  s.trash = [...(s.trash || []), item];
  store.writeJson("launcher.json", s);
}
const trashDir = () => path.join(store.instancesDir(), "_eliminadas");

ipcMain.handle("trash:resolve", async (_e, { action }) => {
  const s = store.readJson("launcher.json", {});
  if (action === "open") { fs.mkdirSync(trashDir(), { recursive: true }); shell.openPath(trashDir()); return { ok: true }; }
  if (action === "delete") {
    for (const t of s.trash || []) await fs.promises.rm(path.join(trashDir(), path.basename(t.folder)), { recursive: true, force: true }).catch(() => {});
  }
  delete s.trash;
  store.writeJson("launcher.json", s);
  return { ok: true };
});

// Carpeta de la versión pedida (o la de "latest" si esa no está instalada)
function installedDir(code, versionId) {
  const found = installs.find(code, versionId);
  if (!found) throw new Error("Esta instancia no está instalada.");
  return installs.dirOf(code, found.folder);
}

// { codigo: [instalaciones] }, leído del disco
function installedMap() {
  const out = {};
  for (const code of installs.codes()) { const l = installs.list(code); if (l.length) out[code] = l; }
  return out;
}

// Instalaciones hechas con versiones anteriores del launcher -> carpeta "latest"
function migrateInstalls() {
  if (store.missingDir()) return;
  installs.migrate(store.readJson("installed.json", {}));
}

ipcMain.handle("catalog", async () => {
  let reconnected = false;
  try {
    if (S.me?.offline) { await cuentas.reconnect(); reconnected = true; }
    const c = await api.call("catalog", { query: { variants: 1 } });
    store.writeJson("catalogo.json", { instances: c.instances, featured: c.featured || null });
    const missing = store.missingDir();
    // Si el disco se conectó con el launcher abierto, se reorganiza (nunca durante una instalación o partida)
    if (!missing && S.wasMissing && !S.installing && !S.playing) { migrateInstalls(); S.wasMissing = false; }
    if (missing) S.wasMissing = true;
    if (Array.isArray(c.existing) && !S.installing && !missing) cleanupDeleted(c.existing);
    return { ok: true, missingDir: missing, trashed: store.readJson("launcher.json", {}).trash || [], instances: c.instances, featured: c.featured || null, installed: missing ? {} : installedMap(), playing: S.playing ? S.playingCode : null, reconnected: reconnected ? S.me : null };
  } catch (e) {
    if (S.me?.offline && e.status !== 401) {
      const c = store.readJson("catalogo.json", { instances: [] }), installed = installedMap();
      return { ok: true, offline: true, trashed: [], instances: c.instances.filter((i) => installed[i.code]), featured: null, installed, playing: S.playing ? S.playingCode : null };
    }
    return fail(e);
  }
});

ipcMain.handle("instances:useDefault", () => {
  if (S.installing || S.playing) return { ok: false, error: "Espera a que termine la operación en curso." };
  store.setInstancesDir(null); S.wasMissing = false; migrateInstalls();
  return { ok: true };
});
const missingMsg = () => `No se encuentra la carpeta de instancias (${store.missingDir()}). Conecta el disco e inténtalo de nuevo.`;
ipcMain.handle("download:cancel", () => ({ ok: game.cancelDownload() }));

ipcMain.handle("installs:sizes", async (_e, { code }) => {
  const out = {};
  for (const i of installs.list(code)) out[i.folder] = await installs.sizeOf(installs.dirOf(code, i.folder)).catch(() => 0);
  return { ok: true, sizes: out };
});

ipcMain.handle("installs:delete", async (_e, { code, folder }) => {
  if (S.playing && String(S.playingCode) === String(code)) return { ok: false, error: "Cierra Minecraft antes de eliminar una versión." };
  if (S.installing) return { ok: false, error: "Espera a que termine la instalación." };
  S.installing = true;
  try {
    await persist.harvest(code);   // los mundos y opciones se guardan antes de borrar
    await fs.promises.rm(installs.dirOf(code, folder), { recursive: true, force: true });
    return { ok: true };
  } catch (e) { return { ok: false, error: "No se pudo eliminar la carpeta: " + e.message }; }
  finally { S.installing = false; }
});

// ---- Carpeta donde se instalan las instancias (la elige el jugador)
const numericDirs = (d) => {
  try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && /^\d+$/.test(e.name)).map((e) => e.name); } catch { return []; }
};
const sameDir = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();   // Windows no distingue mayúsculas
const inside = (child, parent) => { const r = path.relative(parent, child); return !!r && !r.startsWith("..") && !path.isAbsolute(r); };

ipcMain.handle("instances:get", () => {
  const dir = store.instancesDir(), def = store.defaultInstancesDir();
  return { ok: true, dir, defaultDir: def, isDefault: sameDir(dir, def), existing: numericDirs(dir).length };
});

// El jugador elige una carpeta; dentro se crea (si hace falta) una subcarpeta "instances".
ipcMain.handle("instances:pick", async () => {
  const r = await dialog.showOpenDialog(S.win, { title: "Elige dónde instalar las instancias", properties: ["openDirectory", "createDirectory"] });
  if (r.canceled || !r.filePaths[0]) return { ok: true, canceled: true };
  const picked = r.filePaths[0];
  return { ok: true, target: path.basename(picked).toLowerCase() === "instances" ? picked : path.join(picked, "instances") };
});

// target = carpeta nueva (null = volver a la predeterminada). move = mover las instancias ya instaladas.
ipcMain.handle("instances:set", async (_e, { target, move }) => {
  if (S.playing) return { ok: false, error: "Cierra Minecraft antes de cambiar la carpeta." };
  if (S.installing) return { ok: false, error: "Espera a que termine la instalación antes de cambiar la carpeta." };
  try {
    const cur = store.instancesDir(), def = store.defaultInstancesDir();
    const dest = target ? path.resolve(String(target)) : def;
    if (sameDir(cur, dest)) throw new Error("Esa ya es la carpeta actual.");
    if (inside(dest, cur) || inside(cur, dest)) throw new Error("La carpeta nueva no puede estar dentro de la actual, ni al revés.");
    fs.mkdirSync(dest, { recursive: true });
    const probe = path.join(dest, ".3am-prueba"); fs.writeFileSync(probe, "ok"); fs.rmSync(probe, { force: true });

    S.installing = true;   // mientras se mueve no se puede jugar, instalar ni eliminar
    // 1) copiar (si algo falla se borran las copias y no se toca nada de lo original)
    const copied = [], skipped = [];
    if (move) {
      try {
        const trash = path.join(cur, "_eliminadas");
        const trashed = fs.existsSync(trash) ? fs.readdirSync(trash).map((n) => path.join("_eliminadas", n)) : [];
        for (const code of [...numericDirs(cur), ...trashed]) {
          const to = path.join(dest, code);
          if (fs.existsSync(to)) { skipped.push(code); continue; }
          copied.push(code);
          await fs.promises.cp(path.join(cur, code), to, { recursive: true });
        }
      } catch (e) {
        for (const code of copied) fs.rmSync(path.join(dest, code), { recursive: true, force: true });
        throw new Error("No se pudieron copiar las instancias (¿falta espacio en el disco?): " + e.message);
      }
    }
    // 2) guardar la carpeta nueva  3) borrar los originales
    store.setInstancesDir(sameDir(dest, def) ? null : dest);
    migrateInstalls();
    for (const code of copied) await fs.promises.rm(path.join(cur, code), { recursive: true, force: true }).catch(() => {});
    return { ok: true, dir: dest, moved: copied.filter((c) => !c.startsWith("_")).length, skipped };
  } catch (e) { return fail(e); }
  finally { S.installing = false; }
});

// Abre en el explorador la carpeta donde están instaladas ahora todas las instancias
ipcMain.handle("instances:open", async () => {
  const dir = store.instancesDir();
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  const err = await shell.openPath(dir);
  return err ? { ok: false, error: err } : { ok: true };
});

// Abre la carpeta de la instancia (mods, config, logs, crash-reports...) en el explorador
ipcMain.handle("instance:openFolder", async (_e, { code, versionId, folder }) => {
  const n = Number(code);
  if (!Number.isInteger(n) || n < 1) return { ok: false, error: "Instancia inválida." };
  let dir;
  try { dir = folder ? installs.dirOf(n, folder) : installedDir(n, versionId); } catch (e) { return { ok: false, error: e.message }; }
  if (!fs.existsSync(dir)) return { ok: false, error: "Esta versión aún no está instalada." };
  const err = await shell.openPath(dir);
  return err ? { ok: false, error: err } : { ok: true };
});

ipcMain.handle("instance:banner", (_e, { code, versionId }) => {
  try { return game.readBanner(installedDir(code, versionId)); } catch { return null; }
});

// Prioridad: loader elegido al crear la instancia > manifest.json del zip > config.json

Object.assign(module.exports, { noteTrash, installedDir, migrateInstalls, missingMsg });
