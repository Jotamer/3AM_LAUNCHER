// Descarga solo lo que cambió: lee el índice del .zip remoto, reutiliza los archivos iguales que ya están instalados
// y baja el resto con peticiones de rango. Si algo no cuadra, devuelve false y se descarga el .zip completo.
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const TABLE = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(buf) {
  if (zlib.crc32) return zlib.crc32(buf);
  let c = 0xffffffff;
  for (const b of buf) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function range(url, from, to, signal) {
  const r = await fetch(url, { headers: { Range: `bytes=${from}-${to}` }, signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]) });
  if (r.status !== 206) { r.body?.cancel(); throw new Error(`El servidor no admite descargas parciales (${r.status})`); }
  return Buffer.from(await r.arrayBuffer());
}

async function readIndex(url, size, signal) {
  const tail = await range(url, Math.max(0, size - 65600), size - 1, signal);
  const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error("Índice del .zip no encontrado");
  const length = tail.readUInt32LE(end + 12), offset = tail.readUInt32LE(end + 16);
  if (length === 0xffffffff || offset === 0xffffffff) throw new Error("Formato ZIP64");
  const dir = await range(url, offset, offset + length - 1, signal), entries = [];
  for (let i = 0; i + 46 <= dir.length && dir.readUInt32LE(i) === 0x02014b50;) {
    const n = dir.readUInt16LE(i + 28), extra = dir.readUInt16LE(i + 30), comment = dir.readUInt16LE(i + 32);
    entries.push({
      name: dir.toString("utf8", i + 46, i + 46 + n).replace(/\\/g, "/"), nameLength: n,
      method: dir.readUInt16LE(i + 10), flags: dir.readUInt16LE(i + 8), crc: dir.readUInt32LE(i + 16),
      packed: dir.readUInt32LE(i + 20), size: dir.readUInt32LE(i + 24), offset: dir.readUInt32LE(i + 42),
    });
    i += 46 + n + extra + comment;
  }
  return entries;
}

async function fetchEntry(url, total, e, signal) {
  const fetchFrom = (slack) => range(url, e.offset, Math.min(total, e.offset + 30 + e.nameLength + slack + e.packed) - 1, signal);
  let buf = await fetchFrom(256);
  const start = 30 + buf.readUInt16LE(26) + buf.readUInt16LE(28);
  if (start + e.packed > buf.length) buf = await fetchFrom(65535);
  const raw = buf.subarray(start, start + e.packed);
  const data = e.method === 8 ? zlib.inflateRawSync(raw) : e.method === 0 ? raw : null;
  if (!data || data.length !== e.size || crc32(data) !== e.crc) throw new Error(`Archivo dañado al descargar: ${e.name}`);
  return data;
}

// base = carpeta instalada de donde reutilizar; staging = donde se arma el modpack completo
async function build({ url, size, base, staging, status, signal }) {
  const entries = await readIndex(url, size, signal);
  const prefix = entries.map((e) => /^(.*?)mods\/[^/]+\.jar$/i.exec(e.name)?.[1]).find((p) => p !== undefined);
  if (prefix === undefined) return false;

  const need = [];
  let done = 0;
  for (const e of entries) {
    const dest = path.resolve(staging, e.name);
    if (!dest.startsWith(path.resolve(staging) + path.sep)) throw new Error("Ruta inválida dentro del .zip");
    if (e.name.endsWith("/")) { fs.mkdirSync(dest, { recursive: true }); continue; }
    if (e.flags & 1) return false;   // con contraseña
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const local = e.name.startsWith(prefix) ? path.join(base, e.name.slice(prefix.length)) : null;
    const matches = async (f) => { try { return fs.statSync(f).size === e.size && crc32(await fs.promises.readFile(f)) === e.crc; } catch { return false; } };
    if (await matches(dest)) continue;   // ya se bajó antes de cancelar
    if (local && (await matches(local))) await fs.promises.copyFile(local, dest);
    else need.push({ e, dest });
  }

  const total = need.reduce((n, x) => n + x.e.packed, 0);
  if (total > size * 0.7 || need.length > 1500) return false;   // no compensa frente a una sola descarga
  let next = 0;
  status("Descargando solo lo que cambió", 0, true);
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < need.length) {
      const { e, dest } = need[next++];
      await fs.promises.writeFile(dest, await fetchEntry(url, size, e, signal));
      done += e.packed;
      status("Descargando solo lo que cambió", total ? done / total : 1, true);
    }
  }));
  console.log(`[Parcial] ${need.length} de ${entries.length} archivos descargados (${Math.round(total / 1048576)} de ${Math.round(size / 1048576)} MB)`);
  return true;
}

module.exports = { build, crc32 };
