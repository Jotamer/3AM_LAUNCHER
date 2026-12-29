// Ajustes por instancia, estado del servidor y "Reinstalar modpack"
const { write, root } = require("./ayuda");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const net = require("net");
const http = require("http");
const path = require("path");
const Module = require("module");
const AdmZip = require("adm-zip");

const handlers = {};
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === "electron") return { app: { getPath: () => root, getVersion: () => "0" }, safeStorage: {}, ipcMain: { handle: (c, f) => (handlers[c] = f), on: () => {} }, dialog: {}, nativeImage: {}, shell: {} };
  return load.call(this, request, ...rest);
};
require("../src/ipc/ajustes");
const installs = require("../src/installs");
const game = require("../src/game");
const { ping } = require("../src/ping");

const call = (c, a) => handlers[c](null, a);

test("cada ajuste se guarda por separado y se puede volver al global", () => {
  const get = () => call("settings:get", { code: 5 }).settings;
  assert.deepStrictEqual([get().maximize, get().hideLauncher, get().showLauncher], [false, false, true]);
  assert.ok(call("settings:set", { code: 5, jvmArgs: '-Da="con espacios"' }).ok);
  assert.strictEqual(get().jvmArgs, '-Da="con espacios"', "las comillas se conservan");
  assert.deepStrictEqual(get().custom, { ramMb: false, jvmArgs: true });
  assert.ok(call("settings:set", { code: 5, ramMb: 1280 }).ok);
  assert.ok(call("settings:set", { code: 5, hideLauncher: true }).ok);
  assert.deepStrictEqual([get().ramMb, get().jvmArgs, get().hideLauncher], [1280, '-Da="con espacios"', true]);
  assert.strictEqual(call("settings:set", { code: 5, jvmArgs: "mal" }).ok, false);
  call("settings:set", { code: 5, reset: "jvmArgs" });
  assert.deepStrictEqual([get().jvmArgs, get().ramMb, get().hideLauncher], ["", 1280, true]);
  call("settings:set", { code: 5, reset: "ramMb" });
  call("settings:set", { code: 5, hideLauncher: false });
  assert.ok(!("5" in JSON.parse(fs.readFileSync(path.join(root, "settings.json"), "utf8"))));
});

test("el estado del servidor se lee con el ping de Minecraft", async (t) => {
  const json = Buffer.from(JSON.stringify({ version: { name: "1.21.1" }, players: { online: 2, max: 20 } }));
  const len = (n) => (n < 128 ? [n] : [(n & 0x7f) | 0x80, n >> 7]);
  const body = Buffer.concat([Buffer.from([0, ...len(json.length)]), json]);
  const server = net.createServer((s) => s.once("data", () => s.end(Buffer.concat([Buffer.from(len(body.length)), body])))).listen(0);
  t.after(() => server.close());
  const { port } = server.address();
  assert.deepStrictEqual(await ping(`127.0.0.1:${port}`), { online: true, players: 2, max: 20 });
  const closed = net.createServer().listen(0);
  const free = closed.address().port;
  await new Promise((r) => closed.close(r));
  assert.deepStrictEqual(await ping(`127.0.0.1:${free}`, 1000), { online: false });
  assert.deepStrictEqual(await ping("no válido"), { online: false });
});

test("reinstalar baja el .zip completo y conserva los mundos", async (t) => {
  const zip = new AdmZip();
  zip.addFile("mods/a.jar", Buffer.from("original"));
  const body = zip.toBuffer();
  let full = 0;
  const server = http.createServer((req, res) => { if (req.method === "GET" && !req.headers.range) full++; res.setHeader("content-length", body.length); res.end(req.method === "HEAD" ? undefined : body); }).listen(0);
  t.after(() => server.close());
  const info = { url: `http://127.0.0.1:${server.address().port}/m.zip`, size: body.length, partialMin: 0 };
  const latest = path.join(installs.codeDir(7), "latest");
  const install = (full) => game.installInstance(7, info, () => {}, { folder: "latest", full, meta: { versionId: 1, version: "1.0.0" } });
  await install(false);
  write(path.join(latest, "mods", "a.jar"), "dañado");
  write(path.join(latest, "saves", "mundo", "level.dat"), "progreso");
  full = 0;
  await install(true);
  assert.strictEqual(full, 1);
  assert.strictEqual(fs.readFileSync(path.join(latest, "mods", "a.jar"), "utf8"), "original");
  assert.ok(fs.existsSync(path.join(latest, "saves", "mundo", "level.dat")));
});
