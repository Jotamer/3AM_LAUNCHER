// Carpetas de instalación: instances/<id>/latest (última versión pública) e instances/<id>/<versión> (las demás)
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { instancesDir, writeAtomic } = require("./store");

const META = ".3am.json";
const codeDir = (code) => path.join(instancesDir(), String(Number(code)));
const folderName = (version) => String(version).trim().replace(/\s+/g, "-").replace(/[^\w.-]/g, "_");
const dirOf = (code, folder) => {
  if (!/^[\w.-]+$/.test(folder) || /^\.+$/.test(folder)) throw new Error("Carpeta de versión inválida.");
  return path.join(codeDir(code), folder);
};
const readMeta = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, META), "utf8")); } catch { return null; } };
const writeMeta = (dir, meta) => writeAtomic(path.join(dir, META), JSON.stringify(meta));
const hasMods = (dir) => { try { return fs.readdirSync(path.join(dir, "mods")).some((f) => /\.jar$/i.test(f)); } catch { return false; } };
const subDirs = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch { return []; } };
const codes = () => subDirs(instancesDir()).filter((n) => /^\d+$/.test(n));

function list(code) {
  return subDirs(codeDir(code))
    .filter((f) => !f.startsWith(".") && hasMods(path.join(codeDir(code), f)))
    .map((folder) => {
      const m = readMeta(path.join(codeDir(code), folder)) || {};
      return { folder, versionId: m.versionId ?? null, version: m.version || folder, revision: m.revision || 0, loaderVersion: m.loaderVersion || null };
    });
}

// Elige la instalación de una versión; si no está, la de "latest" o la primera que haya
function find(code, versionId) {
  const l = list(code);
  return l.find((x) => x.versionId === Number(versionId)) || l.find((x) => x.folder === "latest") || l[0] || null;
}

function sha1File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha1");
    fs.createReadStream(file).on("data", (c) => h.update(c)).on("end", () => resolve(h.digest("hex"))).on("error", reject);
  });
}

// Lista de mods tal como venían en el .zip: la usa el solucionador de problemas
async function modManifest(dir) {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, "mods"), { withFileTypes: true })) {
    if (!e.isFile() || !/\.jar$/i.test(e.name)) continue;
    const f = path.join(dir, "mods", e.name);
    out.push({ name: e.name, size: fs.statSync(f).size, sha1: await sha1File(f) });
  }
  return out;
}

async function sizeOf(dir) {
  let total = 0;
  for (const e of await fs.promises.readdir(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) total += await sizeOf(f);
    else if (e.isFile()) total += (await fs.promises.stat(f)).size;
  }
  return total;
}

// ---- Reorganización de instalaciones antiguas (instances/<id>/mods) hacia "latest"
const isBackup = (name) => /-respaldo(-\d+)?$/.test(name);
const SYSTEM = new Set(["latest", "persistent_data", "desktop.ini", "Thumbs.db"]);

// Lo que todavía está suelto en la carpeta de la instancia (sin respaldos, temporales ni carpetas de versión)
const legacyEntries = (root) => fs.readdirSync(root, { withFileTypes: true })
  .filter((e) => {
    if (SYSTEM.has(e.name) || isBackup(e.name) || /^\.(new|old)(-|$)/.test(e.name)) return false;
    const full = path.join(root, e.name);
    return !(e.isDirectory() && (fs.existsSync(path.join(full, META)) || fs.existsSync(path.join(full, "mods"))));
  })
  .map((e) => e.name)
  .sort((a, b) => (a === "mods") - (b === "mods"));

const backupName = (src) => {
  let target = `${src}-respaldo`;
  for (let n = 2; fs.existsSync(target); n++) target = `${src}-respaldo-${n}`;
  return target;
};

// Mueve un elemento a "latest" sin sobrescribir ni borrar nada
function moveEntry(root, latest, name) {
  const src = path.join(root, name), dest = path.join(latest, name);
  if (!fs.existsSync(dest)) return fs.renameSync(src, dest);
  // Los mods de dos versiones no se mezclan: si "latest" ya tiene, los antiguos solo quedan de respaldo
  if (!(name === "mods" && hasMods(latest))) fs.cpSync(src, dest, { recursive: true, force: false });
  fs.renameSync(src, backupName(src));
}

// "mods" bloqueada: se copia para que la instancia se pueda jugar. Se arma aparte para no dejarla a medias.
function copyLockedMods(root, latest) {
  const dest = path.join(latest, "mods");
  if (hasMods(latest) || fs.existsSync(dest)) return;
  const partial = path.join(latest, "mods.parcial");
  fs.cpSync(path.join(root, "mods"), partial, { recursive: true, force: true });
  fs.renameSync(partial, dest);
}

// Actualizaciones cortadas a la mitad: se descarta lo nuevo y se recupera lo anterior
function recoverUpdates(root) {
  const latest = path.join(root, "latest"), old = path.join(root, ".old");
  for (const n of fs.readdirSync(root)) {
    const m = /^\.(new|old)-(.+)$/.exec(n);
    if (!m) continue;
    const target = path.join(root, m[2]);
    if (m[1] === "old" && !fs.existsSync(target)) fs.renameSync(path.join(root, n), target);
    else fs.rmSync(path.join(root, n), { recursive: true, force: true });
  }
  if (!fs.existsSync(old)) return;
  if (readMeta(latest)) fs.rmSync(old, { recursive: true, force: true });
  else { fs.rmSync(latest, { recursive: true, force: true }); fs.renameSync(old, latest); }
}

// Se ejecuta al abrir el launcher. Lo que falle queda donde está y se reintenta en el siguiente inicio.
function migrate(legacy = {}) {
  const warn = (what, e) => console.warn(`[Carpetas] ${what}:`, e.message);
  for (const code of codes()) {
    const root = codeDir(code), latest = path.join(root, "latest");
    try { recoverUpdates(root); } catch (e) { warn(`Instancia ${code}, actualización pendiente`, e); }
    try {
      const entries = legacyEntries(root);
      if (!entries.length) continue;
      fs.mkdirSync(latest, { recursive: true });
      for (const name of entries) {
        try { moveEntry(root, latest, name); }
        catch (e) {
          warn(`Instancia ${code}, no se pudo mover "${name}"`, e);
          if (name === "mods") { try { copyLockedMods(root, latest); } catch (e2) { warn(`Instancia ${code}, no se pudo copiar "mods"`, e2); } }
        }
      }
      if (!fs.existsSync(path.join(latest, META))) {
        const rec = legacy[code] || {};
        writeMeta(latest, { versionId: rec.versionId ?? null, version: rec.version || "anterior", revision: rec.revision || 0 });
      }
    } catch (e) { warn(`No se pudo reorganizar la instancia ${code}`, e); }
  }
}

module.exports = { codeDir, dirOf, folderName, readMeta, writeMeta, hasMods, codes, list, find, sha1File, modManifest, sizeOf, migrate };
