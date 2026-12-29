// Detecta el informe de un cierre inesperado y arma el texto para Soporte
const fs = require("fs");
const path = require("path");

// Informe creado durante esta sesión: crash-reports/*.txt (Minecraft) o hs_err_pid*.log (la máquina de Java)
function findCrash(dir, since) {
  const files = [];
  const add = (folder, pattern) => {
    try {
      for (const n of fs.readdirSync(folder)) {
        if (!pattern.test(n)) continue;
        const file = path.join(folder, n), at = fs.statSync(file).mtimeMs;
        if (at >= since) files.push({ file, at });
      }
    } catch {}
  };
  add(path.join(dir, "crash-reports"), /\.txt$/i);
  add(dir, /^hs_err_pid\d+\.log$/i);
  return files.sort((a, b) => b.at - a.at)[0]?.file || null;
}

// El comienzo del informe tiene la causa: va primero y entero hasta donde quepa (el servidor guarda 40.000 caracteres)
function report(file, gameTail, launcherTail) {
  let head = "";
  try { head = fs.readFileSync(file, "utf8").slice(0, 24000); } catch {}
  return [`===== ${path.basename(file)} =====\n${head}`, `===== Juego =====\n${gameTail.slice(-10000)}`, `===== Launcher =====\n${launcherTail.slice(-4000)}`].join("\n\n");
}

module.exports = { findCrash, report };
