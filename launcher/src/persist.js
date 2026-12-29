// instances/<id>/persistent_data: mundos y options.txt del jugador, compartidos entre las versiones del modpack
const fs = require("fs");
const path = require("path");
const installs = require("./installs");
const { writeAtomic } = require("./store");

const dataDir = (code) => path.join(installs.codeDir(code), "persistent_data");
// Claves que Minecraft cambia solo: no cuentan como un cambio del jugador
const VOLATILE = new Set(["version", "lastServer", "tutorialStep", "joinedFirstServer", "skipMultiplayerWarning", "onboardAccessibility"]);

const exists = (p) => fs.existsSync(p);
const mtime = (world) => { try { return fs.statSync(path.join(world, "level.dat")).mtimeMs; } catch { return 0; } };
const listWorlds = (dir) => {
  try {
    return fs.readdirSync(path.join(dir, "saves"), { withFileTypes: true })
      .filter((e) => e.isDirectory() && !/\.(tmp|bak)$/.test(e.name) && exists(path.join(dir, "saves", e.name, "level.dat")))
      .map((e) => e.name);
  } catch { return []; }
};

const readState = (code) => {
  try { return { worlds: {}, deleted: {}, ...JSON.parse(fs.readFileSync(path.join(dataDir(code), "estado.json"), "utf8")) }; }
  catch { return { worlds: {}, deleted: {} }; }
};
const writeState = (code, s) => { fs.mkdirSync(dataDir(code), { recursive: true }); writeAtomic(path.join(dataDir(code), "estado.json"), JSON.stringify(s)); };

// Copia un mundo sin dejarlo nunca a medias
async function copyWorld(from, to) {
  const tmp = to + ".tmp", bak = to + ".bak";
  if (!exists(to) && exists(bak)) await fs.promises.rename(bak, to);
  await fs.promises.rm(tmp, { recursive: true, force: true });
  await fs.promises.cp(from, tmp, { recursive: true, preserveTimestamps: true, filter: (src) => path.basename(src) !== "session.lock" });
  await fs.promises.rm(bak, { recursive: true, force: true });
  if (exists(to)) await fs.promises.rename(to, bak);
  await fs.promises.rename(tmp, to);
  await fs.promises.rm(bak, { recursive: true, force: true });
}

// Lleva a persistent_data los mundos de una carpeta de versión.
// Devuelve los que no se guardaron porque ya existe una copia de una versión más nueva.
async function saveWorlds(code, dir, versionId) {
  const id = versionId ?? -1, state = readState(code), skipped = [];
  fs.mkdirSync(path.join(dataDir(code), "saves"), { recursive: true });
  for (const name of listWorlds(dir)) {
    const from = path.join(dir, "saves", name), to = path.join(dataDir(code), "saves", name);
    if (state.deleted[name]) {
      if (mtime(from) <= state.deleted[name]) continue;   // el jugador lo borró y no lo ha vuelto a jugar
      delete state.deleted[name];
    }
    const have = exists(path.join(to, "level.dat"));
    if (have && mtime(from) <= mtime(to)) continue;
    if (have && id < (state.worlds[name] ?? -1)) { skipped.push(name); continue; }
    await copyWorld(from, to);
    state.worlds[name] = id;
  }
  writeState(code, state);
  return skipped;
}

// Un mundo borrado dentro del juego no debe reaparecer: la copia se aparta en persistent_data/eliminados
function forgetDeleted(code, before, dir, versionId) {
  const now = new Set(listWorlds(dir)), state = readState(code);
  for (const name of before) {
    const kept = path.join(dataDir(code), "saves", name);
    if (now.has(name) || !exists(kept) || (versionId ?? -1) < (state.worlds[name] ?? -1)) continue;
    const trash = path.join(dataDir(code), "eliminados");
    fs.mkdirSync(trash, { recursive: true });
    fs.renameSync(kept, path.join(trash, `${name}-${Date.now()}`));
    state.deleted[name] = Date.now();
    delete state.worlds[name];
  }
  writeState(code, state);
}

// ---- options.txt
function readOptions(file) {
  try {
    const map = new Map();
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const i = line.indexOf(":");
      if (i > 0) map.set(line.slice(0, i), line.slice(i + 1));
    }
    return map.size ? map : null;
  } catch { return null; }
}
// Solo claves presentes en ambos: las que agregan los mods al arrancar no son cambios del jugador
const differs = (a, b) => [...a].some(([k, v]) => !VOLATILE.has(k) && b.has(k) && b.get(k) !== v);
// Los valores del jugador mandan; las opciones nuevas del modpack se conservan
function mergeOptions(file, mine) {
  const out = readOptions(file) || new Map();
  for (const [k, v] of mine) if (k !== "version" || !out.has(k)) out.set(k, v);
  writeAtomic(file, [...out].map(([k, v]) => `${k}:${v}`).join("\n") + "\n");
}
const savedOptions = (code) => path.join(dataDir(code), "options.txt");

// Antes de instalar o eliminar versiones: recoge lo que haya en las carpetas instaladas
async function harvest(code) {
  const list = installs.list(code).sort((a, b) => (a.versionId ?? -1) - (b.versionId ?? -1));
  for (const x of list) await saveWorlds(code, installs.dirOf(code, x.folder), x.versionId);
  if (exists(savedOptions(code))) return;
  const from = [list.find((x) => x.folder === "latest"), ...list.reverse()].filter(Boolean)
    .map((x) => path.join(installs.dirOf(code, x.folder), "options.txt")).find(exists);
  if (from) { fs.mkdirSync(dataDir(code), { recursive: true }); fs.copyFileSync(from, savedOptions(code)); }
}

// Copia los datos del jugador a una versión recién descargada
async function apply(code, dir) {
  for (const name of listWorlds(dataDir(code))) {
    fs.mkdirSync(path.join(dir, "saves"), { recursive: true });
    await copyWorld(path.join(dataDir(code), "saves", name), path.join(dir, "saves", name));
  }
  const mine = readOptions(savedOptions(code));
  if (mine) mergeOptions(path.join(dir, "options.txt"), mine);
}

const startSession = (dir) => ({ worlds: listWorlds(dir), options: readOptions(path.join(dir, "options.txt")) });

async function endSession(code, dir, versionId, before) {
  forgetDeleted(code, before.worlds, dir, versionId);
  const skipped = await saveWorlds(code, dir, versionId);
  const now = readOptions(path.join(dir, "options.txt")), saved = readOptions(savedOptions(code));
  let optionsChanged = false;
  if (now && !saved) fs.copyFileSync(path.join(dir, "options.txt"), savedOptions(code));   // primera vez
  else if (now && before.options) optionsChanged = differs(before.options, now) && differs(saved, now);
  return { optionsChanged, skipped };
}

// El jugador eligió que sus opciones actuales sean las permanentes del modpack
function keepOptions(code, dir) {
  const mine = readOptions(path.join(dir, "options.txt"));
  if (!mine) throw new Error("No se encontró options.txt.");
  fs.mkdirSync(dataDir(code), { recursive: true });
  fs.copyFileSync(path.join(dir, "options.txt"), savedOptions(code));
  for (const x of installs.list(code)) {
    const file = path.join(installs.dirOf(code, x.folder), "options.txt");
    if (path.dirname(file) !== dir) mergeOptions(file, mine);
  }
}

module.exports = { dataDir, readOptions, mergeOptions, listWorlds, harvest, apply, startSession, endSession, keepOptions };
