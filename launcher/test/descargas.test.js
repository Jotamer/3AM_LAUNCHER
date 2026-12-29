const { write, root } = require("./ayuda");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const crypto = require("crypto");
const AdmZip = require("adm-zip");
const installs = require("../src/installs");
const game = require("../src/game");

const serve = (t, handler) => {
  const server = http.createServer(handler).listen(0);
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}/m.zip`;
};

test("corrección conservando cambios: respeta config y mods del jugador", async (t) => {
  const pack = (files) => { const z = new AdmZip(); for (const [n, v] of Object.entries(files)) z.addFile(n, Buffer.from(v)); return z.toBuffer(); };
  let body = pack({ "mods/base.jar": "1", "mods/opcional.jar": "1", "config/a.toml": "modpack1" });
  const url = serve(t, (req, res) => { res.setHeader("content-length", body.length); res.end(req.method === "HEAD" ? undefined : body); });
  const install = (keepMine) => game.installInstance(5, { url }, () => {}, { folder: "latest", keepMine, meta: { versionId: 1, version: "1.0.0" } });
  const latest = path.join(installs.codeDir(5), "latest");
  const read = (f) => fs.readFileSync(path.join(latest, f), "utf8");

  await install();
  write(path.join(latest, "config", "a.toml"), "mio");
  write(path.join(latest, "mods", "extra.jar"), "extra");
  fs.renameSync(path.join(latest, "mods", "opcional.jar"), path.join(latest, "mods", "opcional.jar.disabled"));
  body = pack({ "mods/base.jar": "2", "mods/opcional.jar": "2", "config/a.toml": "modpack2", "config/b.toml": "nuevo" });

  await install(true);
  assert.strictEqual(read("config/a.toml"), "mio");
  assert.strictEqual(read("config/b.toml"), "nuevo");
  assert.strictEqual(read("mods/base.jar"), "2");
  assert.strictEqual(read("mods/extra.jar"), "extra");
  assert.ok(!fs.existsSync(path.join(latest, "mods", "opcional.jar")));

  await install(false);
  assert.strictEqual(read("config/a.toml"), "modpack2");
  assert.ok(!fs.existsSync(path.join(latest, "mods", "extra.jar")));
});

test("una descarga cancelada se reanuda", { skip: !fs.existsSync(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "curl.exe")) }, async (t) => {
  const body = crypto.randomBytes(400000), sha = crypto.createHash("sha256").update(body).digest("hex");
  const ranges = [];
  let slow = true;
  const url = serve(t, (req, res) => {
    const from = Number(/bytes=(\d+)-/.exec(req.headers.range || "")?.[1] || 0);
    if (req.method === "GET") ranges.push(from);
    res.writeHead(from ? 206 : 200, { "content-length": body.length - from, ...(from ? { "content-range": `bytes ${from}-${body.length - 1}/${body.length}` } : {}) });
    if (req.method === "HEAD") return res.end();
    if (slow) return res.write(body.subarray(0, 100000));
    res.end(body.subarray(from));
  });
  const dest = path.join(root, "grande.zip");
  const first = game.download(url, dest, () => {}, sha, { cancellable: true });
  while (!fs.existsSync(dest) || fs.statSync(dest).size < 90000) await new Promise((r) => setTimeout(r, 50));
  assert.ok(game.cancelDownload());
  await assert.rejects(first, (e) => e.cancelled);
  slow = false;
  await game.download(url, dest, () => {}, sha);
  assert.ok(ranges.at(-1) > 0);
  assert.strictEqual(crypto.createHash("sha256").update(fs.readFileSync(dest)).digest("hex"), sha);
});
