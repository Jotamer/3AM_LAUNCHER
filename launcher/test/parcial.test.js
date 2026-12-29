const { write } = require("./ayuda");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const crypto = require("crypto");
const AdmZip = require("adm-zip");
const installs = require("../src/installs");
const game = require("../src/game");

test("al actualizar solo se descarga lo que cambió", async (t) => {
  const big = crypto.randomBytes(300000);
  const pack = (files) => { const z = new AdmZip(); for (const [n, v] of Object.entries(files)) z.addFile(n, Buffer.from(v)); return z.toBuffer(); };
  let body = pack({ "Pack/mods/grande.jar": big, "Pack/mods/chico.jar": "v1", "Pack/config/a.toml": "a" });
  let full = 0, sent = 0;
  const server = http.createServer((req, res) => {
    const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range || "");
    if (!m) { if (req.method === "GET") full++; res.setHeader("content-length", body.length); return res.end(req.method === "HEAD" ? undefined : body); }
    const part = body.subarray(Number(m[1]), Number(m[2]) + 1);
    sent += part.length;
    res.writeHead(206, { "content-length": part.length });
    res.end(part);
  }).listen(0);
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}/m.zip`;
  const install = () => game.installInstance(8, { url, size: body.length, partialMin: 0 }, () => {}, { folder: "latest", meta: { versionId: 1, version: "1.0.0" } });
  const latest = path.join(installs.codeDir(8), "latest");

  await install();
  const before = full;
  body = pack({ "Pack/mods/grande.jar": big, "Pack/mods/chico.jar": "v2-nuevo", "Pack/config/a.toml": "a", "Pack/mods/otro.jar": "x" });
  sent = 0;
  await install();

  assert.strictEqual(full, before, "no debe bajar el .zip completo");
  assert.ok(sent < body.length / 2, `se bajaron ${sent} de ${body.length} bytes`);
  assert.strictEqual(fs.readFileSync(path.join(latest, "mods", "chico.jar"), "utf8"), "v2-nuevo");
  assert.ok(fs.readFileSync(path.join(latest, "mods", "grande.jar")).equals(big));
  assert.ok(fs.existsSync(path.join(latest, "mods", "otro.jar")));
});

test("una descarga parcial cancelada continúa donde quedó", async (t) => {
  const pack = (files) => { const z = new AdmZip(); for (const [n, v] of Object.entries(files)) z.addFile(n, Buffer.from(v)); return z.toBuffer(); };
  const big = crypto.randomBytes(300000);
  let body = pack({ "mods/grande.jar": big, "mods/a.jar": "1", "mods/b.jar": "1" });
  let asked = [], hang = false, stuck = () => {};
  const server = http.createServer((req, res) => {
    const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range || "");
    if (!m) { res.setHeader("content-length", body.length); return res.end(req.method === "HEAD" ? undefined : body); }
    const part = body.subarray(Number(m[1]), Number(m[2]) + 1);
    const name = part.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4])) ? part.toString("utf8", 30, 30 + part.readUInt16LE(26)) : null;
    if (name) asked.push(name);
    if (hang && name === "mods/b.jar") return stuck();
    res.writeHead(206, { "content-length": part.length });
    res.end(part);
  }).listen(0);
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}/m.zip`;
  const info = () => ({ url, size: body.length, partialMin: 0, sha256: crypto.createHash("sha256").update(body).digest("hex") });
  const install = () => game.installInstance(9, info(), () => {}, { folder: "latest", meta: { versionId: 1, version: "1.0.0" } });
  const latest = path.join(installs.codeDir(9), "latest");

  await install();
  body = pack({ "mods/grande.jar": big, "mods/a.jar": "version dos de a", "mods/b.jar": "version dos de b" });
  hang = true;
  const waiting = new Promise((resolve) => (stuck = resolve));
  const first = install();
  await waiting;
  await new Promise((r) => setTimeout(r, 300));   // deja que a.jar termine de escribirse
  assert.ok(game.cancelDownload());
  await assert.rejects(first, (e) => e.cancelled);

  hang = false; asked = [];
  await install();
  assert.deepStrictEqual(asked, ["mods/b.jar"]);
  assert.strictEqual(fs.readFileSync(path.join(latest, "mods", "a.jar"), "utf8"), "version dos de a");
  assert.strictEqual(fs.readFileSync(path.join(latest, "mods", "b.jar"), "utf8"), "version dos de b");
});

