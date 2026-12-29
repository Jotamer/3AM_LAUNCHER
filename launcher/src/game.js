// CONFIGURACION Y DEPENDENCIAS
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const { Readable } = require("stream");
const { pipeline } = require("stream/promises");
const { dataDir, instancesDir } = require("./store");
const installs = require("./installs");
const persist = require("./persist");
const delta = require("./delta");



// UTILIDADES DE SISTEMA
const dirs = () => {
  const b = dataDir();
  return {
    shared: path.join(b, "shared"),
    runtime: path.join(b, "runtime"),
    tmp: path.join(b, "tmp"),
    instances: instancesDir(),
  };
};

const ensure = (p) => { fs.mkdirSync(p, { recursive: true }); return p; };

const { sha256File } = require("./github");



// GESTOR DE DESCARGAS
let active = null;   // descarga que el jugador puede cancelar
function cancelDownload() {
  if (!active) return false;
  active.cancelled = true;
  active.stop?.();
  return true;
}
const cancelledError = () => Object.assign(new Error("Descarga cancelada."), { cancelled: true });

async function download(url, dest, onPct, expectedSha, { cancellable } = {}) {
  const task = { cancelled: false, stop: null };
  if (cancellable) active = task;
  try { return await downloadTask(task, url, dest, onPct, expectedSha); }
  finally { if (active === task) active = null; }
}

async function downloadTask(task, url, dest, onPct, expectedSha) {
  const attempts = expectedSha ? 3 : 1;
  let lastErr = null;
  const sysRoot = process.env.SystemRoot || "C:\\Windows";
  const curlPath = path.join(sysRoot, "System32", "curl.exe");

  let totalSize = 0;
  try {
    const h = await fetch(url, { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(20000) });
    totalSize = Number(h.headers.get("content-length")) || 0;
  } catch (e) {}

  // Con SHA-256 se puede reanudar un archivo a medias: al final se comprueba que quedó bien
  const resume = Boolean(expectedSha) && fs.existsSync(curlPath);
  if (!expectedSha) fs.rmSync(dest, { force: true });
  else if (fs.existsSync(dest) && (await sha256File(dest)) === expectedSha.toLowerCase()) return;

  for (let i = 1; i <= attempts; i++) {
    if (task.cancelled) throw cancelledError();
    try {
      if (fs.existsSync(curlPath)) {
        console.log(`[Descarga] Iniciando con curl... (Tamaño esperado: ${(totalSize / 1024 / 1024).toFixed(2)} MB)`);
        
        await new Promise((resolve, reject) => {
          const p = spawn(curlPath, [
            "-L", "-sS", "--fail", "--retry", "3", "--connect-timeout", "20",
            "--speed-limit", "1024", "--speed-time", "60",   // corta una conexión colgada
            ...(resume ? ["-C", "-"] : []), "-o", dest, url,
          ], { windowsHide: true });
          task.stop = () => p.kill();
          let errLog = "";
          p.stderr.on("data", (d) => (errLog += d.toString()));
          
          const timer = setInterval(() => {
            try {
              if (fs.existsSync(dest) && totalSize > 0) {
                const current = fs.statSync(dest).size;
                if (onPct) onPct(Math.min(current / totalSize, 0.99));
              }
            } catch (e) {}
          }, 500);

          p.on("close", (code) => {
            clearInterval(timer);
            if (code === 0) return resolve();
            // El servidor no permite continuar desde donde quedó: se empieza de cero
            if (code === 33 || /\b416\b/.test(errLog)) fs.rmSync(dest, { force: true });
            reject(new Error(errLog || `curl terminó con el código ${code}`));
          });
          p.on("error", (err) => {
            clearInterval(timer);
            reject(err);
          });
        });
      } else {
        console.log("[Descarga] Iniciando con fetch (curl no encontrado)...");
        const abort = new AbortController();
        task.stop = () => abort.abort();
        const r = await fetch(url, { signal: abort.signal });
        if (!r.ok) throw new Error(`Descarga fallida (${r.status})`);
        const total = Number(r.headers.get("content-length")) || 0;
        let got = 0;
        const src = Readable.fromWeb(r.body);
        src.on("data", (c) => { got += c.length; if (total && onPct) onPct(got / total); });
        await pipeline(src, fs.createWriteStream(dest));
      }

      const onDisk = fs.statSync(dest).size;
      console.log(`[Descarga completada] Archivo en disco: ${(onDisk / 1024 / 1024).toFixed(2)} MB`);
      if (onPct) onPct(1); 

      if (!expectedSha) return;

      const actual = await sha256File(dest);
      if (actual === expectedSha.toLowerCase()) {
        console.log(`[Descarga] OK (${onDisk} bytes, sha256 ${actual})`);
        return;
      }
      lastErr = new Error(`El archivo descargado está dañado (SHA-256 esperado ${expectedSha.toLowerCase()}, obtenido ${actual}).`);
      console.warn(`[Descarga] intento ${i}/${attempts}: ${lastErr.message}`);
      fs.rmSync(dest, { force: true });
    } catch (err) {
      if (task.cancelled) throw cancelledError();
      lastErr = err;
      console.warn(`[Descarga] intento ${i}/${attempts} falló: ${err.message}`);
    }
  }
  if (!resume) fs.rmSync(dest, { force: true });   // si se puede reanudar, lo descargado se conserva
  throw lastErr;
}



// BUSQUEDA DE EJECUTABLE JAVA
function findJava(root, targetExe = "javaw.exe") {
  if (!fs.existsSync(root)) return null;
  
  const quickPath = path.join(root, "bin", targetExe);
  
  if (fs.existsSync(quickPath)) return quickPath;
  const search = (dir) => {
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          const found = search(fullPath);
          if (found) return found;
        } else if (entry.isFile() && entry.name.toLowerCase() === targetExe.toLowerCase()) {
          return fullPath;
        }
      }
    } catch { return null; }
    return null;
  };
  return search(root);
}



// EXTRACTOR DE ARCHIVOS ZIP
async function extractZip(zipPath, destDir) {
  ensure(destDir);
  const sysRoot = process.env.SystemRoot || "C:\\Windows";
  let lastError = "";

  const sevenZip = "C:\\Program Files\\7-Zip\\7z.exe";
  if (fs.existsSync(sevenZip)) {
    try {
      console.log("[Extractor] Intentando con 7-Zip...");
      await new Promise((resolve, reject) => {
        const p = spawn(sevenZip, ["x", zipPath, `-o${destDir}`, "-y"], { windowsHide: true });
        let err = "";
        p.stderr.on("data", (d) => (err += d.toString()));
        p.on("close", (c) => (c === 0 ? resolve() : reject(new Error(err))));
        p.on("error", reject);
      });
      return; 
    } catch (e) { lastError = e.message; console.warn("[Extractor] 7-Zip falló:", e.message); }
  }

  try {
    console.log("[Extractor] Intentando con PowerShell .NET ZipFile...");
    const psPath = path.join(sysRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    await new Promise((resolve, reject) => {
      const script = `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${zipPath.replace(/'/g, "''")}', '${destDir.replace(/'/g, "''")}')`;
      const ps = spawn(psPath, ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true });
      let stderr = "";
      ps.stderr.on("data", (d) => (stderr += d.toString()));
      ps.on("close", (c) => (c === 0 ? resolve() : reject(new Error(stderr))));
      ps.on("error", reject);
    });
    return; 
  } catch (e) { lastError = e.message; console.warn("[Extractor] PowerShell .NET falló:", e.message); }

  try {
    console.log("[Extractor] Intentando con adm-zip...");
    const AdmZip = require("adm-zip");
    const zip = new AdmZip(zipPath);
    zip.extractAllTo(destDir, true);
    return; 
  } catch (e) {
    lastError = e.message;
    console.warn("[Extractor] adm-zip falló o no está instalado:", e.message);
  }

  throw new Error(`Todos los métodos de descompresión fallaron. Revisa si el archivo está dañado. Último error: ${lastError}`);
}



// INSTALACION DE DEPENDENCIAS CORE
// La última versión de Java de Adoptium, con su SHA-256. Se extrae aparte y solo se renombra si terminó bien.
async function installJava(major, status) {
  const { runtime, tmp } = dirs();
  const root = path.join(runtime, `java${major}`);
  let found = findJava(root);
  if (found) return found;

  const api = `https://api.adoptium.net/v3/assets/latest/${major}/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse`;
  const r = await fetch(api, { signal: AbortSignal.timeout(20000) });
  const pack = r.ok ? (await r.json())[0]?.binary?.package : null;
  if (!pack?.link || !pack?.checksum) throw new Error(`No se pudo consultar la descarga de Java ${major}. Inténtalo de nuevo en unos minutos.`);

  ensure(tmp); ensure(runtime);
  const zip = path.join(tmp, `java${major}.zip`), partial = `${root}.tmp`;
  status(`Descargando Java ${major}`, 0);
  await download(pack.link, zip, (p) => status(`Descargando Java ${major}`, p), pack.checksum);

  status("Instalando Java", null);
  try {
    fs.rmSync(partial, { recursive: true, force: true });
    await extractZip(zip, partial);
    if (!findJava(partial)) throw new Error("No se encontró javaw.exe en el paquete.");
    fs.rmSync(root, { recursive: true, force: true });
    fs.renameSync(partial, root);
  } catch (err) {
    throw new Error(`Error al instalar Java ${major}: ${err.message}`);
  } finally {
    fs.rmSync(zip, { force: true });
    fs.rmSync(partial, { recursive: true, force: true });
  }
  return findJava(root);
}

const ensureJava = (status) => installJava(21, status);

async function ensureNeoForge(javaw, nf, status) {
  const { shared, tmp } = dirs();
  const id = `neoforge-${nf}`;
  const versionDir = path.join(shared, "versions", id);
  // La marca existe mientras el instalador trabaja: si quedó, la instalación anterior no terminó
  const marker = path.join(shared, "versions", `${id}.instalando`);
  if (fs.existsSync(path.join(versionDir, `${id}.json`)) && !fs.existsSync(marker)) return id;
  fs.rmSync(versionDir, { recursive: true, force: true });
  ensure(shared); ensure(tmp);
  const lp = path.join(shared, "launcher_profiles.json");
  if (!fs.existsSync(lp)) fs.writeFileSync(lp, JSON.stringify({ profiles: {} }));

  const jar = path.join(tmp, `neoforge-${nf}-installer.jar`);
  status("Descargando NeoForge", 0);
  await download(`https://maven.neoforged.net/releases/net/neoforged/neoforge/${nf}/neoforge-${nf}-installer.jar`, jar, (p) => status("Descargando NeoForge", p));

  status("Instalando NeoForge (puede tardar varios minutos)", null);
  const java = javaw.replace(/javaw\.exe$/i, "java.exe");
  ensure(path.dirname(marker));
  fs.writeFileSync(marker, "");
  await new Promise((resolve, reject) => {
    const p = spawn(java, ["-jar", jar, "--installClient", shared], { windowsHide: true });
    let log = "";
    p.stdout.on("data", (d) => (log += d));
    p.stderr.on("data", (d) => (log += d));
    p.on("error", reject);
    p.on("close", (c) => (c === 0 ? resolve() : reject(new Error("Falló la instalación de NeoForge:\n" + log.slice(-600)))));
  }).catch((e) => { fs.rmSync(versionDir, { recursive: true, force: true }); throw e; });
  fs.rmSync(marker, { force: true });
  fs.rmSync(jar, { force: true });
  return id;
}



// GESTION DE INSTANCIAS Y MODPACKS
function findPackRoot(base, depth = 3) {
  if (fs.existsSync(path.join(base, "mods"))) return base;
  if (depth === 0) return null;
  let subs = [];
  try { subs = fs.readdirSync(base, { withFileTypes: true }).filter((e) => e.isDirectory()); } catch { return null; }
  subs.sort((a, b) => (b.name === "overrides") - (a.name === "overrides"));
  for (const s of subs) {
    const r = findPackRoot(path.join(base, s.name), depth - 1);
    if (r) return r;
  }
  return null;
}

function listJars(dir) {
  try { return fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".jar")); } catch { return []; }
}

// Comprueba que haya espacio antes de descargar (zip + extracción + instalación)
function checkSpace(size, target, extra = 0) {
  if (!size || !fs.statfsSync) return;
  const { tmp } = dirs();
  ensure(tmp); ensure(target);
  const free = (d) => { const s = fs.statfsSync(d); return s.bavail * s.bsize; };
  const same = fs.statSync(tmp).dev === fs.statSync(target).dev;
  const needs = same ? [[tmp, size * 4]] : [[tmp, size * 2.5], [target, size * 1.5]];
  for (const [d, bytes] of needs) {
    const need = bytes + extra + 200 * 1048576;
    if (free(d) < need) throw new Error(`No hay espacio suficiente en el disco ${path.parse(d).root}: se necesitan ${(need / 1073741824).toFixed(1)} GB libres y quedan ${(free(d) / 1073741824).toFixed(1)} GB.`);
  }
}

// Marca de qué .zip es lo que quedó en la carpeta temporal: así una descarga parcial cancelada continúa donde quedó
const partialMark = (staging) => `${staging}.sha`;
const readText = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };

async function partialDownload(code, folder, info, staging, status) {
  const base = [folder, "latest", ...installs.list(code).map((x) => x.folder)]
    .map((f) => installs.dirOf(code, f)).find((d) => installs.hasMods(d));
  if (!base || !info.size || info.size < (info.partialMin ?? 20 * 1048576)) return false;
  const abort = new AbortController(), task = { cancelled: false, stop: () => abort.abort() };
  active = task;
  const mark = partialMark(staging);
  const discard = () => { fs.rmSync(mark, { force: true }); fs.rmSync(staging, { recursive: true, force: true }); };
  try {
    if (!info.sha256 || readText(mark) !== info.sha256) discard();
    ensure(staging);
    if (info.sha256) fs.writeFileSync(mark, info.sha256);
    if (await delta.build({ url: info.url, size: info.size, base, staging, status, signal: abort.signal })) { fs.rmSync(mark, { force: true }); return true; }
  } catch (e) {
    if (task.cancelled) { if (!info.sha256) discard(); throw cancelledError(); }
    abort.abort();   // detiene las demás descargas en curso antes de pasar al .zip completo
    console.warn("[Parcial] Se descargará completo:", e.message);
  } finally { if (active === task) active = null; }
  discard();
  return false;
}

// folder = carpeta de destino ("latest" o el número de versión). previous = qué hacer con lo que había en "latest":
// "keep" (pasa a la carpeta de su versión), "delete" (se elimina) o nada (se actualiza en el sitio).
async function installInstance(code, info, status, { folder, previous, keepMine, full, meta }) {
  const { tmp } = dirs();
  const dir = installs.dirOf(code, folder);
  ensure(tmp);
  // La versión nueva se arma aparte y se cambia al final con dos renombres
  const work = path.join(installs.codeDir(code), `.new-${folder}`);
  const inPlace = fs.existsSync(dir) && !previous;
  let extra = 0;
  for (const d of [persist.dataDir(code), inPlace ? dir : null]) if (d && fs.existsSync(d)) extra += await installs.sizeOf(d);
  checkSpace(info.size, installs.codeDir(code), extra);
  // El nombre lleva el SHA-256: una descarga a medias se reanuda solo si es el mismo archivo
  const zipName = `inst-${code}-${String(info.sha256 || "sin-verificar").slice(0, 12)}.zip`;
  for (const n of fs.readdirSync(tmp)) if (n.startsWith(`inst-${code}-`) && n.endsWith(".zip") && n !== zipName) fs.rmSync(path.join(tmp, n), { force: true });
  const zip = path.join(tmp, zipName);
  const staging = path.join(tmp, `inst-${code}-extract`);

  // Si ya hay una versión instalada, primero se intenta bajar solo lo que cambió
  // full = reinstalar: se baja el .zip entero, sin aprovechar nada de lo que ya está en el equipo
  if (full) fs.rmSync(partialMark(staging), { force: true });
  const reused = !full && (await partialDownload(code, folder, info, staging, status));
  if (!reused) await download(info.url, zip, (p) => status("Descargando modpack", p, true), info.sha256, { cancellable: true });

  status("Instalando archivos", null);
  if (!reused) fs.rmSync(staging, { recursive: true, force: true });
  ensure(staging);

  try {
    if (!reused) await extractZip(zip, staging);

    const root = findPackRoot(staging);
    if (!root) {
      const top = fs.readdirSync(staging).slice(0, 15).join(", ") || "(vacío)";
      throw new Error(`El zip no contiene una carpeta "mods". Contenido en la raíz: ${top}`);
    }

    if (listJars(path.join(root, "mods")).length === 0) throw new Error('La carpeta "mods" del modpack no contiene ningún .jar.');

    // Recién ahora (descarga y extracción completas) se toca lo instalado
    status("Guardando tus mundos y opciones", null);
    await persist.harvest(code);
    status("Instalando archivos", null);
    await fs.promises.rm(work, { recursive: true, force: true });
    if (inPlace) {
      const mods = path.join(dir, "mods");
      await fs.promises.cp(dir, work, { recursive: true, preserveTimestamps: true, filter: (src) => src !== mods });
    } else ensure(work);
    const myOptions = inPlace && fs.existsSync(path.join(root, "options.txt")) ? persist.readOptions(path.join(work, "options.txt")) : null;
    await fs.promises.cp(root, work, { recursive: true, force: true, filter: inPlace ? keepsPlayerFiles(root, keepMine) : undefined });
    if (myOptions) persist.mergeOptions(path.join(work, "options.txt"), myOptions);
    if (keepMine && inPlace) keepPlayerMods(dir, work);

    const rootManifest = path.join(staging, "manifest.json");
    if (root !== staging && fs.existsSync(rootManifest) && !fs.existsSync(path.join(work, "manifest.json"))) {
      fs.copyFileSync(rootManifest, path.join(work, "manifest.json"));
    }
    if (!inPlace) await persist.apply(code, work);
    installs.writeMeta(work, { ...meta, mods: await installs.modManifest(root) });   // solo los del modpack

    await swap(code, dir, folder, previous, work);
    console.log(`[Instalación] Raíz del modpack: ${root} | destino: ${dir}`);
  } catch (err) {
    const kept = path.join(tmp, `inst-${code}.failed.zip`);
    try { fs.rmSync(kept, { force: true }); fs.renameSync(zip, kept); } catch {}
    throw new Error(`Falló la instalación del modpack: ${err.message}`);
  } finally {
    fs.rmSync(zip, { force: true });
    await fs.promises.rm(staging, { recursive: true, force: true });   // B6: sin congelar la ventana
    await fs.promises.rm(work, { recursive: true, force: true });
  }
}

// Actualizando en el sitio, lo del jugador no se reemplaza por lo que traiga el .zip: sus mundos y su lista de
// servidores nunca, y conservando cambios, tampoco los archivos de config/ que ya tenga. (options.txt se mezcla aparte.)
function keepsPlayerFiles(root, keepMine) {
  return (src, dest) => {
    const [top, ...rest] = path.relative(root, src).split(path.sep);
    if (!fs.existsSync(dest)) return true;
    if (top === "saves") return rest.length === 0;   // un mundo que ya existe se deja entero
    if (top === "servers.dat" || (keepMine && top === "config")) return !fs.statSync(dest).isFile();
    return true;
  };
}

// Mods que puso o desactivó el jugador: se distinguen con la lista guardada al instalar
function keepPlayerMods(dir, work) {
  const known = installs.readMeta(dir)?.mods;
  if (!known) return;
  const fromPack = new Set(known.map((m) => m.name));
  let files = [];
  try { files = fs.readdirSync(path.join(dir, "mods")); } catch {}
  for (const name of files) {
    const base = name.replace(/\.disabled$/i, "");
    if (!/\.jar$/i.test(base) || (name === base && fromPack.has(name))) continue;
    if (name !== base) fs.rmSync(path.join(work, "mods", base), { force: true });
    fs.copyFileSync(path.join(dir, "mods", name), path.join(work, "mods", name));
  }
}

// Pone la carpeta nueva en su sitio. La anterior se conserva hasta que el cambio termina.
async function swap(code, dir, folder, previous, work) {
  let aside = null;
  if (fs.existsSync(dir)) {
    aside = path.join(installs.codeDir(code), `.old-${folder}`);
    if (previous === "keep") {
      const name = installs.folderName(installs.readMeta(dir)?.version || "anterior");
      aside = installs.dirOf(code, name);
      for (let n = 2; fs.existsSync(aside); n++) aside = installs.dirOf(code, `${name}-${n}`);
    } else fs.rmSync(aside, { recursive: true, force: true });
    try { fs.renameSync(dir, aside); }
    catch { throw new Error("No se pudo mover la versión anterior. Cierra las ventanas o programas que estén usando su carpeta e inténtalo de nuevo."); }
  }
  try { fs.renameSync(work, dir); }
  catch (e) { if (aside) fs.renameSync(aside, dir); throw e; }
  if (aside && previous !== "keep") await fs.promises.rm(aside, { recursive: true, force: true }).catch(() => {});
}

function removeInstance(code) {
  const n = Number(code);
  if (!Number.isInteger(n) || n < 1) return;
  const { instances, tmp } = dirs();
  const dir = path.join(instances, String(n));
  let trashed = null;
  if (fs.existsSync(dir)) {
    const played = installs.list(n).length || persist.listWorlds(persist.dataDir(n)).length;
    if (played) {
      const name = installs.list(n).map((x) => installs.readMeta(installs.dirOf(n, x.folder))?.name).find(Boolean) || `Instancia ${n}`;
      const folder = `${n}-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
      ensure(path.join(instances, "_eliminadas"));
      fs.renameSync(dir, path.join(instances, "_eliminadas", folder));
      trashed = { folder, name };
    } else fs.rmSync(dir, { recursive: true, force: true });
  }
  fs.rmSync(path.join(tmp, `inst-${n}.failed.zip`), { force: true });
  try { for (const f of fs.readdirSync(tmp)) if (f.startsWith(`inst-${n}-`) && f.endsWith(".zip")) fs.rmSync(path.join(tmp, f), { force: true }); } catch {}
  fs.rmSync(path.join(tmp, `inst-${n}-extract`), { recursive: true, force: true });
  fs.rmSync(partialMark(path.join(tmp, `inst-${n}-extract`)), { force: true });
  return trashed;
}

function readBanner(dir) {
  const types = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
  for (const ext of Object.keys(types)) {
    const f = path.join(dir, `modpack-banner.${ext}`);
    try {
      if (fs.existsSync(f) && fs.statSync(f).size < 15 * 1048576) return `data:${types[ext]};base64,${fs.readFileSync(f).toString("base64")}`;
    } catch {}
  }
  return null;
}

function readManifest(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")); } catch { return {}; }
}

function offlineUuid(name) {
  const h = crypto.createHash("md5").update("OfflinePlayer:" + name).digest();
  h[6] = (h[6] & 0x0f) | 0x30;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}



// EMPIEZA CARGA DE JUEGO
function neoForgeJvmArgs(versionId, shared) {
  const jsonPath = path.join(shared, "versions", versionId, `${versionId}.json`);
  const json = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  const libDir = path.join(shared, "libraries");

  return (json.arguments?.jvm || [])
    .filter((a) => typeof a === "string") 
    .map((a) =>
      a
        .replace(/\$\{library_directory\}/g, libDir)
        .replace(/\$\{classpath_separator\}/g, ";")
        .replace(/\$\{version_name\}/g, versionId)
    )
    .filter((a) => !a.includes("${") && a !== "-cp");
}

// ZGC solo existe de forma generacional desde Java 21 (y es el único modo desde Java 24).
// Si el jugador elige su propio recolector en los argumentos, no se añade ninguno.
function gcArgsFor(javaMajor, extraJvmArgs = []) {
  if (javaMajor < 21 || extraJvmArgs.some((a) => /^-XX:\+Use\w+GC$/.test(a))) return [];
  return ["-XX:+UseZGC", ...(javaMajor < 24 ? ["-XX:+ZGenerational"] : [])];
}

// Entrar directo a un servidor: desde 1.20 existe "quick play"; antes se usa --server/--port
function quickPlayFor(mc, address) {
  if (!address || !/^[A-Za-z0-9.-]{1,253}(:\d{1,5})?$/.test(address)) return null;
  const [major, minor = 0] = String(mc).split(".").map(Number);
  return { type: major > 1 || minor >= 20 ? "multiplayer" : "legacy", identifier: address };
}

function launch({ server, gameDir, mc, nf, loader = "neoforge", versionId, javaw, javaMajor, user, memory, minMemory, extraJvmArgs = [], onClose, onLog }) {
  const { shared } = dirs();
  const { Client } = require("minecraft-launcher-core");   // pesada: se carga al jugar, no al abrir el launcher
  const launcher = new Client();

  launcher.on("debug", (e) => { console.log("[MLC Debug]:", e); if (onLog) onLog("l", String(e)); });   
  launcher.on("data", (e) => { console.log("[MLC Data]:", e); if (onLog) onLog("g", String(e)); });      
  launcher.on("close", (c) => {
    console.log("[MLC Close]: Proceso cerrado con código:", c);
    if (onClose) onClose(c);
  });

  const uuid = offlineUuid(user);

  console.log("Iniciando lanzamiento con Javaw en:", javaw);
  console.log("Directorio de instancia:", gameDir);

  const custom = versionId || `neoforge-${nf}`;
  const jvmArgs = loader === "fabric" ? [] : neoForgeJvmArgs(custom, shared);

  const performanceArgs = [
    ...gcArgsFor(javaMajor, extraJvmArgs),
    "-XX:+DisableExplicitGC",
    "-XX:+PerfDisableSharedMem",
    "-Dforge.forceNoDataFixer=true" 
  ];

  return launcher.launch({
    authorization: {
      access_token: "0",
      client_token: "0",
      uuid,
      name: user,
      user_properties: "{}",
      meta: { type: "mojang", demo: false },
    },
    root: shared,
    javaPath: javaw,
    version: { number: mc, type: "release", custom },
    memory: { max: memory, min: minMemory || memory },
    customArgs: [...jvmArgs, ...performanceArgs, ...extraJvmArgs],
    ...(quickPlayFor(mc, server) ? { quickPlay: quickPlayFor(mc, server) } : {}),
    overrides: { gameDirectory: gameDir },
  });
}



// REVISA VERSION DE JAVA Y LOADERS
async function javaMajorFor(mc) {
  const local = path.join(dirs().shared, "versions", mc, `${mc}.json`);
  try { return JSON.parse(fs.readFileSync(local, "utf8")).javaVersion?.majorVersion || 8; } catch {}
  try {
    const getJson = async (u) => (await fetch(u, { signal: AbortSignal.timeout(20000) })).json();
    const man = await getJson("https://launchermeta.mojang.com/mc/game/version_manifest_v2.json");
    const v = man.versions.find((x) => x.id === mc);
    if (!v) throw new Error("versión desconocida");
    return (await getJson(v.url)).javaVersion?.majorVersion || 8;
  } catch (e) {
    console.warn(`[Java] No se pudo consultar la versión de Java para ${mc}, se usa 21:`, e.message);
    return 21;
  }
}

const ensureJavaFor = (major, status) => installJava(major, status);

async function ensureFabric(mc, loaderVersion, status) {
  const { shared } = dirs();
  const id = `fabric-loader-${loaderVersion}-${mc}`;
  const file = path.join(shared, "versions", id, `${id}.json`);
  if (fs.existsSync(file)) return id;

  status("Descargando Fabric", null);
  const url = `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mc)}/${encodeURIComponent(loaderVersion)}/profile/json`;
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`Fabric no tiene el loader ${loaderVersion} para Minecraft ${mc} (respuesta ${r.status}).`);
  const profile = await r.json();
  if (profile.id !== id) throw new Error(`El perfil de Fabric trae un id inesperado: ${profile.id}`);
  ensure(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify(profile, null, 2));
  return id;
}

async function ensureLoader({ loader, mc, loaderVersion, javaw, status }) {
  if (loader === "fabric") return ensureFabric(mc, loaderVersion, status);
  return ensureNeoForge(javaw, loaderVersion, status);
}



// EXPORTACION DE MODULO
module.exports = { download, ensureJava, ensureJavaFor, javaMajorFor, ensureFabric, ensureLoader, ensureNeoForge, installInstance, extractZip, removeInstance, readBanner, readManifest, launch, offlineUuid, findJava, dirs, gcArgsFor, quickPlayFor, cancelDownload };