// Actualización automática del launcher (electron-updater) y novedades después de actualizar
const { app } = require("electron");
const fs = require("fs");
const path = require("path");
const store = require("./store");

let autoUpdater = null;

function start(send) {
  if (!app.isPackaged) return;   // con "npm start" no hay nada que actualizar
  try { ({ autoUpdater } = require("electron-updater")); } catch (e) { return console.warn("[Actualizador]", e.message); }
  autoUpdater.autoDownload = false;
  autoUpdater.on("update-available", (i) => send("update", { state: "available", version: i.version }));
  autoUpdater.on("download-progress", (p) => send("update", { state: "downloading", pct: p.percent / 100 }));
  autoUpdater.on("update-downloaded", () => autoUpdater.quitAndInstall(true, true));
  autoUpdater.on("error", (e) => send("update", { state: "error", error: e.message }));
}

const check = () => { if (autoUpdater) autoUpdater.checkForUpdates().catch((e) => console.warn("[Actualizador]", e.message)); };
const download = () => autoUpdater.downloadUpdate().then(() => ({ ok: true })).catch((e) => ({ ok: false, error: e.message }));

const cmp = (a, b) => {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};

// Secciones "## x.y.z" de cambios.md que el jugador todavía no ha visto
function news(isFresh) {
  const current = app.getVersion();
  const seen = store.readJson("launcher.json", {}).seenVersion;
  if (seen && cmp(current, seen) <= 0) return null;
  if (!seen && isFresh) { markSeen(); return null; }   // instalación nueva: no hay "novedades"
  let text = "";
  try { text = fs.readFileSync(path.join(__dirname, "..", "cambios.md"), "utf8"); } catch { return null; }
  const parts = text.split(/^(?=## \d+\.\d+\.\d+)/m).filter((s) => {
    const v = /^## (\d+\.\d+\.\d+)/.exec(s)?.[1];
    return v && cmp(v, current) <= 0 && (seen ? cmp(v, seen) > 0 : v === current);
  });
  return parts.length ? parts.join("\n") : null;
}

function markSeen() {
  const s = store.readJson("launcher.json", {});
  s.seenVersion = app.getVersion();
  store.writeJson("launcher.json", s);
}

module.exports = { start, check, download, news, markSeen };
