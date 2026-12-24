const { write } = require("./ayuda");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const installs = require("../src/installs");

const has = (...p) => fs.existsSync(path.join(...p));

test("migrate pasa una instalación antigua a latest sin sobrescribir", () => {
  const dir = installs.codeDir(1);
  write(path.join(dir, "mods", "a.jar"));
  write(path.join(dir, "config", "a.toml"), "antiguo");
  write(path.join(dir, "config", "b.toml"), "b");
  write(path.join(dir, "latest", "config", "a.toml"), "nuevo");
  installs.migrate({ 1: { versionId: 7, version: "1.0.0" } });
  assert.strictEqual(fs.readFileSync(path.join(dir, "latest", "config", "a.toml"), "utf8"), "nuevo");
  assert.ok(has(dir, "latest", "config", "b.toml"));
  assert.ok(has(dir, "config-respaldo", "a.toml"));
  assert.strictEqual(installs.list(1)[0].versionId, 7);
});

test("migrate recupera una actualización cortada a la mitad", () => {
  const dir = installs.codeDir(2);
  write(path.join(dir, ".old-latest", "mods", "a.jar"));
  write(path.join(dir, ".new-latest", "mods", "b.jar"));
  installs.migrate({});
  assert.ok(has(dir, "latest", "mods", "a.jar"));
  assert.ok(!has(dir, ".new-latest"));
});
