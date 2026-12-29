const { write, root } = require("./ayuda");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const AdmZip = require("adm-zip");
const installs = require("../src/installs");
const persist = require("../src/persist");
const game = require("../src/game");

const has = (...p) => fs.existsSync(path.join(...p));

test("actualizar conservando y eliminando no pierde mundos ni opciones", async (t) => {
  const zip = new AdmZip();
  zip.addFile("mods/b.jar", Buffer.from("jar"));
  zip.addFile("options.txt", Buffer.from("fov:0.0\nnueva:1\n"));
  const body = zip.toBuffer();
  const server = http.createServer((req, res) => { res.setHeader("content-length", body.length); res.end(req.method === "HEAD" ? undefined : body); }).listen(0);
  t.after(() => server.close());
  const info = { url: `http://127.0.0.1:${server.address().port}/m.zip`, size: body.length };
  const install = (version, id, previous) => game.installInstance(3, info, () => {}, { folder: "latest", previous, meta: { versionId: id, version } });
  const latest = path.join(installs.codeDir(3), "latest");

  await install("1.0.0", 1, null);
  write(path.join(latest, "saves", "mundo", "level.dat"), "progreso");
  write(path.join(latest, "options.txt"), "fov:0.8\n");

  await install("1.1.0", 2, "keep");
  assert.ok(has(installs.codeDir(3), "1.0.0", "saves", "mundo", "level.dat"));
  assert.ok(has(latest, "saves", "mundo", "level.dat"));
  assert.match(fs.readFileSync(path.join(latest, "options.txt"), "utf8"), /fov:0\.8[\s\S]*nueva:1/);

  await install("1.2.0", 3, "delete");
  assert.ok(!has(installs.codeDir(3), "1.1.0"));
  assert.ok(has(latest, "saves", "mundo", "level.dat"));
  assert.ok(has(persist.dataDir(3), "saves", "mundo", "level.dat"));
});

test("una instancia retirada se aparta en vez de borrarse", () => {
  write(path.join(installs.codeDir(4), "latest", "mods", "a.jar"));
  const moved = game.removeInstance(4);
  assert.ok(has(root, "data", "instances", "_eliminadas", moved.folder, "latest", "mods", "a.jar"));
});

test("corregir una versión no pisa las opciones, servidores ni mundos del jugador", async (t) => {
  const zip = new AdmZip();
  for (const [n, v] of [["mods/a.jar", "1"], ["options.txt", "fov:0.0\nnueva:1\n"], ["servers.dat", "modpack"], ["saves/demo/level.dat", "modpack"]]) zip.addFile(n, Buffer.from(v));
  const body = zip.toBuffer();
  const server = http.createServer((req, res) => { res.setHeader("content-length", body.length); res.end(req.method === "HEAD" ? undefined : body); }).listen(0);
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/m.zip`;
  const install = (keepMine) => game.installInstance(6, { url }, () => {}, { folder: "latest", keepMine, meta: { versionId: 1, version: "1.0.0" } });
  const latest = path.join(installs.codeDir(6), "latest");
  const read = (f) => fs.readFileSync(path.join(latest, f), "utf8");

  await install();
  for (const keepMine of [true, false]) {
    write(path.join(latest, "options.txt"), "fov:0.9\n");
    write(path.join(latest, "servers.dat"), "mio");
    write(path.join(latest, "saves", "demo", "level.dat"), "progreso");
    await install(keepMine);
    assert.match(read("options.txt"), /fov:0\.9[\s\S]*nueva:1/);
    assert.strictEqual(read("servers.dat"), "mio");
    assert.strictEqual(read("saves/demo/level.dat"), "progreso");
  }
});
