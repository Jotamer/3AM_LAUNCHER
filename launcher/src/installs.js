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

// Al abrir el launcher: pasa las instalaciones antiguas (instances/<id>/mods) a "latest" y recupera actualizaciones cortadas
function migrate(legacy = {}) {
  for (const code of codes()) {
    const root = codeDir(code);
    try {
      const old = path.join(root, ".old"), latest = path.join(root, "latest");
      // Cambios de carpeta cortados a la mitad: se descarta lo nuevo y se recupera lo anterior
      for (const n of fs.readdirSync(root)) {
        const m = /^\.(new|old)-(.+)$/.exec(n);
        if (!m) continue;
        const target = path.join(root, m[2]);
        if (m[1] === "old" && !fs.existsSync(target)) fs.renameSync(path.join(root, n), target);
        else fs.rmSync(path.join(root, n), { recursive: true, force: true });
      }
      if (fs.existsSync(old)) {
        if (readMeta(latest)) fs.rmSync(old, { recursive: true, force: true });
        else { fs.rmSync(latest, { recursive: true, force: true }); fs.renameSync(old, latest); }
      }
      if (!fs.existsSync(path.join(root, "mods"))) continue;
      const versions = new Set(Object.values(legacy).map((v) => folderName(v.version || "")));
      const entries = fs.readdirSync(root).filter((n) => n !== "latest" && n !== "persistent_data" && !(versions.has(n) && readMeta(path.join(root, n))));
      fs.mkdirSync(latest, { recursive: true });
      entries.sort((a, b) => (a === "mods") - (b === "mods"));   // "mods" al final: si se corta, se reintenta
      for (const n of entries) fs.renameSync(path.join(root, n), path.join(latest, n));
      const rec = legacy[code] || {};
      writeMeta(latest, { versionId: rec.versionId ?? null, version: rec.version || "anterior", revision: rec.revision || 0 });
    } catch (e) { console.warn(`[Carpetas] No se pudo reorganizar la instancia ${code}:`, e.message); }
  }
}

module.exports = { codeDir, dirOf, folderName, readMeta, writeMeta, hasMods, codes, list, find, sha1File, modManifest, sizeOf, migrate };
