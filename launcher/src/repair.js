// Solucionador de problemas: busca archivos vacíos, dañados o a medio descargar y los repone
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { sha1File, readMeta } = require("./installs");

const getJson = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`No se pudo descargar ${url} (${r.status})`);
  return r.json();
};

// Descarga a un archivo temporal y solo lo deja en su sitio si está completo
async function fetchFile(url, dest, sha1) {
  const r = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error(`No se pudo descargar ${path.basename(dest)} (${r.status})`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const part = dest + ".part";
  fs.writeFileSync(part, Buffer.from(await r.arrayBuffer()));
  if (sha1 && (await sha1File(part)) !== sha1) { fs.rmSync(part, { force: true }); throw new Error(`${path.basename(dest)} llegó dañado. Revisa tu conexión.`); }
  fs.renameSync(part, dest);
}

// Un .jar es un zip: si le falta el final del directorio central, está cortado
function zipOk(file) {
  let fd;
  try {
    const size = fs.statSync(file).size;
    if (size < 22) return false;
    const buf = Buffer.alloc(Math.min(size, 65557));
    fd = fs.openSync(file, "r");
    fs.readSync(fd, buf, 0, buf.length, size - buf.length);
    return buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])) !== -1;
  } catch { return false; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

const walk = (dir) => {
  let out = [];
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      out = out.concat(e.isDirectory() ? walk(f) : [f]);
    }
  } catch {}
  return out;
};

const javaRuns = (javaw) => new Promise((res) => execFile(javaw.replace(/javaw\.exe$/i, "java.exe"), ["-version"], { windowsHide: true, timeout: 20000 }, (e) => res(!e)));

async function pool(items, size, fn) {
  let n = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (n < items.length) await fn(items[n++]); }));
}

// Archivos de Java, Minecraft y loader
async function repairGame({ shared, runtime, mc, versionId, loader, javaMajor, findJava, status }) {
  let fixed = 0;
  const remove = (f) => { fs.rmSync(f, { recursive: true, force: true }); fixed++; };

  status("Revisando Java", null);
  const javaRoot = path.join(runtime, `java${javaMajor}`);
  const javaw = findJava(javaRoot);
  if (fs.existsSync(javaRoot) && (!javaw || !(await javaRuns(javaw)))) remove(javaRoot);

  status("Revisando archivos de versión", null);
  const vdir = path.join(shared, "versions", versionId);
  const vanillaFile = path.join(vdir, `${mc}.json`), loaderFile = path.join(vdir, `${versionId}.json`);
  const indexFile = path.join(shared, "assets", "indexes", `${versionId}.json`);
  for (const f of [vanillaFile, loaderFile, indexFile, path.join(shared, "versions", mc, `${mc}.json`), path.join(shared, "launcher_profiles.json")]) {
    if (!fs.existsSync(f)) continue;
    try { JSON.parse(fs.readFileSync(f, "utf8")); } catch { remove(f); }
  }

  if (!fs.existsSync(vanillaFile)) {
    const man = await getJson("https://launchermeta.mojang.com/mc/game/version_manifest_v2.json");
    const v = man.versions.find((x) => x.id === mc);
    if (!v) throw new Error(`Mojang no tiene la versión ${mc}.`);
    await fetchFile(v.url, vanillaFile, v.sha1);
  }
  const vanilla = JSON.parse(fs.readFileSync(vanillaFile, "utf8"));
  if (!fs.existsSync(indexFile)) await fetchFile(vanilla.assetIndex.url, indexFile, vanilla.assetIndex.sha1);

  const jar = path.join(vdir, `${versionId}.jar`);
  if (fs.existsSync(jar) && (await sha1File(jar)) !== vanilla.downloads.client.sha1) {
    status("Descargando Minecraft", null); fixed++;
    await fetchFile(vanilla.downloads.client.url, jar, vanilla.downloads.client.sha1);
  }

  status("Revisando librerías", 0);
  const libDir = path.join(shared, "libraries");
  for (const lib of vanilla.libraries || []) {
    const a = lib.downloads?.artifact;
    if (!a?.path) continue;
    const f = path.join(libDir, a.path);
    if (fs.existsSync(f) && (await sha1File(f)) !== a.sha1) { fixed++; await fetchFile(a.url, f, a.sha1); }
  }
  let loaderBroken = false;
  const jars = walk(libDir).filter((f) => /\.(jar|zip|part)$/i.test(f));
  jars.forEach((f, i) => {
    if (i % 25 === 0) status("Revisando librerías", i / jars.length);
    if (f.endsWith(".part") || !zipOk(f)) { remove(f); loaderBroken = true; }
  });
  // NeoForge genera sus librerías con su instalador: si falta alguna sana, se vuelve a instalar
  if (loaderBroken && loader === "neoforge") fs.rmSync(loaderFile, { force: true });

  const objects = Object.values(JSON.parse(fs.readFileSync(indexFile, "utf8")).objects || {});
  let done = 0;
  await pool(objects, 8, async ({ hash }) => {
    const f = path.join(shared, "assets", "objects", hash.slice(0, 2), hash);
    let ok = false;
    try { ok = (await sha1File(f)) === hash; } catch {}
    if (!ok) { await fetchFile(`https://resources.download.minecraft.net/${hash.slice(0, 2)}/${hash}`, f, hash); fixed++; }
    if (++done % 40 === 0) status("Revisando y descargando recursos", done / objects.length);
  });
  return fixed;
}

// Mods del modpack: devuelve cuántos faltan o están dañados
async function damagedMods(dir) {
  const known = readMeta(dir)?.mods;
  const mods = path.join(dir, "mods");
  let bad = 0;
  if (known) {
    for (const m of known) {
      const f = path.join(mods, m.name);
      // Un mod desactivado por el jugador (.disabled) no cuenta como daño
      if (fs.existsSync(f + ".disabled")) continue;
      try { if (fs.statSync(f).size !== m.size || (await sha1File(f)) !== m.sha1) bad++; } catch { bad++; }
    }
  } else {
    bad = walk(mods).filter((f) => /\.jar$/i.test(f) && !zipOk(f)).length;
  }
  return bad;
}

module.exports = { repairGame, damagedMods, zipOk };
