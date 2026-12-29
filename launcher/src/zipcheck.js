// Comprueba un modpack ANTES de subirlo, leyendo solo el índice del .zip (no carga el archivo en memoria)
const fs = require("fs");

const MAX = 2 * 1024 ** 3;   // GitHub no admite archivos de 2 GiB o más en un release

function entryNames(file) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const read = (pos, len) => { const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, pos); return b; };
    const tail = read(Math.max(0, size - 65600), Math.min(size, 65600));
    const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (end < 0) throw new Error("El archivo no es un .zip completo.");
    let length = tail.readUInt32LE(end + 12), offset = tail.readUInt32LE(end + 16);
    if (offset === 0xffffffff || length === 0xffffffff) {   // formato ZIP64
      const at = Number(tail.readBigUInt64LE(end - 20 + 8)), head = read(at, 56);
      length = Number(head.readBigUInt64LE(40)); offset = Number(head.readBigUInt64LE(48));
    }
    const dir = read(offset, length), names = [];
    for (let i = 0; i + 46 <= dir.length && dir.readUInt32LE(i) === 0x02014b50;) {
      const n = dir.readUInt16LE(i + 28);
      names.push(dir.toString("utf8", i + 46, i + 46 + n).replace(/\\/g, "/"));
      i += 46 + n + dir.readUInt16LE(i + 30) + dir.readUInt16LE(i + 32);
    }
    return names;
  } finally { fs.closeSync(fd); }
}

function checkModpackZip(file) {
  if (fs.statSync(file).size >= MAX) throw new Error("El .zip pesa 2 GiB o más y GitHub no lo admite. Reduce el modpack.");
  if (!entryNames(file).some((n) => /(^|\/)mods\/[^/]+\.jar$/i.test(n))) throw new Error('El .zip no contiene una carpeta "mods" con archivos .jar: nadie podría instalarlo.');
}

module.exports = { checkModpackZip };
