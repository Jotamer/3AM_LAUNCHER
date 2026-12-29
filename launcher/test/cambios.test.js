// Changelogs del launcher: releases de GitHub, caché y modo sin conexión
require("./ayuda");
const test = require("node:test");
const assert = require("node:assert");
const store = require("../src/store");
const { load, fromApi, merge, bundled } = require("../src/lanzamientos");

const release = (tag, body, extra) => ({ tag_name: tag, body, published_at: "2026-12-01T00:00:00Z", ...extra });
const answer = (data, status = 200) => async () => ({ status, ok: status >= 200 && status < 300, headers: { get: () => '"e1"' }, json: async () => data });
const expire = () => { const c = store.readJson("lanzamientos.json", null); store.writeJson("lanzamientos.json", { ...c, at: 0 }); };

test("ordena por número de versión y completa con las notas incluidas", () => {
  const list = merge(fromApi([release("v1.9.0", "a\r\nb"), release("v1.10.0", ""), release("v2.0.0", "x", { draft: true }), release("sin-version", "x")]), { "1.10.0": "notas locales" });
  assert.deepStrictEqual(list.map((r) => [r.version, r.text]), [["1.10.0", "notas locales"], ["1.9.0", "a\nb"]]);
  assert.ok(bundled()["1.3.2"], "las notas de la versión actual vienen en el launcher");
});

test("guarda en disco, no repite la consulta y funciona sin conexión", async () => {
  const fail = async () => { throw new Error("sin red"); };
  const nothing = await load(fail);
  assert.ok(nothing.offline && nothing.list.length, "sin caché quedan las notas incluidas");
  const first = await load(answer([release("v1.3.2", "hola")]));
  assert.deepStrictEqual([first.offline, first.list[0].text], [false, "hola"]);
  let calls = 0;
  await load(async () => { calls++; });
  assert.strictEqual(calls, 0, "reciente: se usa la copia del disco");
  expire();
  assert.strictEqual((await load(answer(null, 304))).list[0].text, "hola");
  expire();
  const off = await load(answer({}, 403));   // límite de GitHub agotado
  assert.deepStrictEqual([off.offline, off.list[0].text], [true, "hola"]);
});
