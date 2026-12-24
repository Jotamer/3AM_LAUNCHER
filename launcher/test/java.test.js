require("./ayuda");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const game = require("../src/game");
const { parseJvmArgs } = require("../src/jvm");
const log = require("../src/log");

test("recolector de basura según la versión de Java", () => {
  assert.deepStrictEqual(game.gcArgsFor(8), []);
  assert.deepStrictEqual(game.gcArgsFor(17), []);
  assert.deepStrictEqual(game.gcArgsFor(21), ["-XX:+UseZGC", "-XX:+ZGenerational"]);
  assert.deepStrictEqual(game.gcArgsFor(25), ["-XX:+UseZGC"]);
  assert.deepStrictEqual(game.gcArgsFor(21, ["-XX:+UseG1GC"]), []);
});

test("argumentos de la JVM", () => {
  assert.deepStrictEqual(parseJvmArgs('-Da="x y" -XX:+UseG1GC').args, ["-Da=x y", "-XX:+UseG1GC"]);
  assert.ok(parseJvmArgs("-Xmx8G").error);
  assert.ok(parseJvmArgs("hola").error);
});

test("el visor de Markdown dibuja listas de tareas", () => {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "renderer", "markdown.js"), "utf8") + ";this.M = typeof Markdown !== 'undefined' ? Markdown : window.Markdown;", context);
  assert.match(context.M.render("- [x] hecho"), /checkbox" disabled checked/);
});

test("el registro no guarda tokens", () => {
  const out = log.clean("x-session: eyJaaa.bbb.ccc y ghp_abcdefghijklmnopqrstuvwxyz --accessToken 0123abc");
  assert.ok(!/eyJaaa|ghp_abc|0123abc/.test(out));
});
