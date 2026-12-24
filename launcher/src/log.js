// Registro propio del launcher: userData/logs/launcher.log (con una copia anterior, launcher.1.log)
const fs = require("fs");
const os = require("os");
const path = require("path");
const util = require("util");

const MAX = 1024 * 1024;
let file = null;

// Quita tokens y la carpeta personal antes de guardar o enviar
function clean(text) {
  let out = String(text)
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[token]")
    .replace(/\b(gh[pousr]_\w{20,}|github_pat_\w{20,})/g, "[token]")
    .replace(/((?:x-session|authorization|--accessToken)["']?\s*[:=, ]\s*["']?)(?:(?:Bearer|token)\s+)?[^\s"',}]+/gi, "$1[token]");
  for (const home of [os.homedir(), os.homedir().replace(/\\/g, "/")]) if (home.length > 3) out = out.split(home).join("~");
  return out;
}

function write(level, args) {
  if (!file) return;
  try {
    if (fs.existsSync(file) && fs.statSync(file).size > MAX) fs.renameSync(file, file.replace(/\.log$/, ".1.log"));
    fs.appendFileSync(file, clean(`${new Date().toISOString()} ${level} ${util.format(...args)}`) + "\n");
  } catch {}   // el registro nunca debe romper el launcher
}

function start(userData, version) {
  const dir = path.join(userData, "logs");
  fs.mkdirSync(dir, { recursive: true });
  file = path.join(dir, "launcher.log");
  for (const [method, level] of [["log", "INFO"], ["warn", "AVISO"], ["error", "ERROR"]]) {
    const original = console[method].bind(console);
    console[method] = (...args) => { original(...args); write(level, args); };
  }
  // "Monitor": solo anota el fallo, sin cambiar lo que hace Electron con él
  process.on("uncaughtExceptionMonitor", (e) => write("ERROR", [e]));
  process.on("unhandledRejection", (e) => write("ERROR", ["Promesa sin capturar:", e]));
  console.log(`[Launcher] ${version} | ${os.platform()} ${os.release()} | ${Math.round(os.totalmem() / 1073741824)} GB de RAM`);
}

const tail = (chars) => { try { return fs.readFileSync(file, "utf8").slice(-chars); } catch { return ""; } };

module.exports = { start, clean, tail };
