// Prepara un "userData" temporal y sustituye a Electron para probar los módulos con Node
const Module = require("module");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "3am-"));
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === "electron") return { app: { getPath: () => root }, safeStorage: {} };
  return load.call(this, request, ...rest);
};
process.on("exit", () => fs.rmSync(root, { recursive: true, force: true }));

const write = (file, text = "x", when) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  if (when) fs.utimesSync(file, when, when);
};

module.exports = { root, write };
