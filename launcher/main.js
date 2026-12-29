// Arranque del launcher. Lo que puede pedir la interfaz está en src/ipc/, separado por área.
const { app, BrowserWindow, ipcMain, dialog, shell, nativeImage } = require("electron");
const THEMES = require("./renderer/themes");
const path = require("path");
const log = require("./src/log");
const store = require("./src/store");
const installs = require("./src/installs");
const updater = require("./src/updater");
const presence = require("./src/presence");
const cfg = require("./config.json");
const game = require("./src/game");
const { S, send } = require("./src/ipc/estado");
const cuentas = require("./src/ipc/cuentas");
const ajustes = require("./src/ipc/ajustes");
require("./src/ipc/soporte");
const catalogo = require("./src/ipc/catalogo");
require("./src/ipc/juego");
require("./src/ipc/moderacion");
require("./src/ipc/comunidad");

function createWindow() {
  const theme = THEMES.resolve(ajustes.readTheme());
  S.win = new BrowserWindow({
    width: 1040, height: 700, minWidth: 860, minHeight: 600,
    title: "3AM Studios Launcher", icon: path.join(__dirname, "renderer", "logos", THEMES.LOGOS[theme.logo].file),
    autoHideMenuBar: true, backgroundColor: theme.colors.bg,
    // Barra de título propia (negra, con el logo); Windows dibuja solo los botones minimizar/maximizar/cerrar.
    show: false,   // se muestra con la pantalla de carga ya dibujada, no como un rectángulo vacío
    titleBarStyle: "hidden", titleBarOverlay: { color: "#000000", symbolColor: "#ffffff", height: 32 },
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false },
  });
  // La ventana nunca cambia de página ni abre otras (por ejemplo, al soltar un archivo encima)
  S.win.webContents.on("will-navigate", (e) => e.preventDefault());
  S.win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  S.win.on("close", (e) => {
    const why = S.uploading ? "Se está subiendo una versión." : S.installing ? "Hay una instalación u operación en curso."
      : S.playing ? "Minecraft sigue abierto: si cierras el launcher, tus mundos y opciones no se guardarán en persistent_data." : null;
    if (!why) return;
    const choice = dialog.showMessageBoxSync(S.win, {
      type: "warning", buttons: ["Seguir abierto", "Cerrar de todos modos"], defaultId: 0, cancelId: 0,
      title: "3AM Launcher", message: "¿Cerrar el launcher?", detail: why,
    });
    if (choice === 0) e.preventDefault();
  });
  const reveal = () => { if (!S.win.isDestroyed() && !S.win.isVisible()) S.win.show(); };
  S.win.once("ready-to-show", reveal);
  setTimeout(reveal, 3000);   // por si el aviso no llega, la ventana nunca queda oculta
  S.win.loadFile(path.join(__dirname, "renderer", "index.html"));
}

app.setAppUserModelId("com.3amstudios.launcher");

// Un solo launcher a la vez: al abrirlo de nuevo se muestra la ventana que ya está abierta
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();
else app.on("second-instance", () => {
  if (!S.win) return;
  if (S.win.isMinimized()) S.win.restore();
  S.win.show();
  S.win.focus();
});

// Lo que puede tardar (leer las carpetas de instancias, actualizador, Discord) se hace recién cuando la
// interfaz avisa que la pantalla de carga ya está en pantalla. La interfaz espera esta respuesta.
let booted = false;
ipcMain.handle("app:boot", () => {
  if (booted) return;
  booted = true;
  // Equipo sin uso previo del launcher: no se muestran "novedades" (se comprueba antes de iniciar sesión)
  S.freshInstall = !cuentas.readAcc().list.length && !store.loadSecret("session") && !installs.codes().length;
  catalogo.migrateInstalls(); updater.start(send); presence.start(cfg.discordClientId);
});

app.whenReady().then(() => {
  if (!primary) return;
  log.start(app.getPath("userData"), app.getVersion());
  createWindow();
});
app.on("before-quit", () => { game.cancelDownload(); presence.stop(); cuentas.leavePresence(); });
app.on("window-all-closed", () => app.quit());