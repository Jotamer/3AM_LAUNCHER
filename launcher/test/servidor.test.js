const { write, root } = require("./ayuda");
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const game = require("../src/game");
const crash = require("../src/crash");

test("entrar directo al servidor según la versión de Minecraft", () => {
  assert.strictEqual(game.quickPlayFor("1.21.1", "play.ejemplo.com").type, "multiplayer");
  assert.strictEqual(game.quickPlayFor("1.19.2", "10.0.0.1:25565").type, "legacy");
  assert.strictEqual(game.quickPlayFor("1.21.1", "a b --x"), null);
  assert.strictEqual(game.quickPlayFor("1.21.1", ""), null);
});

test("solo cuenta el informe de la sesión actual", () => {
  const dir = path.join(root, "juego"), now = Date.now();
  write(path.join(dir, "crash-reports", "viejo.txt"), "x", new Date(now - 60000));
  assert.strictEqual(crash.findCrash(dir, now - 1000), null);
  write(path.join(dir, "crash-reports", "nuevo.txt"), "CAUSA " + "a".repeat(90000));
  const file = crash.findCrash(dir, now - 1000);
  assert.ok(file.endsWith("nuevo.txt"));
  const text = crash.report(file, "j".repeat(90000), "l".repeat(90000));
  assert.ok(text.includes("CAUSA") && text.length < 40000);
});
