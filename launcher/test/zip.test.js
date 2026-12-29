const { write, root } = require("./ayuda");
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const fs = require("fs");
const AdmZip = require("adm-zip");
const { checkModpackZip } = require("../src/zipcheck");

test("solo se suben .zip con mods", () => {
  const make = (name, entry) => { const z = new AdmZip(); z.addFile(entry, Buffer.from("x")); const f = path.join(root, name); fs.writeFileSync(f, z.toBuffer()); return f; };
  assert.doesNotThrow(() => checkModpackZip(make("bien.zip", "Pack/mods/a.jar")));
  assert.throws(() => checkModpackZip(make("sin.zip", "config/a.toml")), /mods/);
  write(path.join(root, "roto.zip"), "no soy un zip");
  assert.throws(() => checkModpackZip(path.join(root, "roto.zip")), /zip/);
});
