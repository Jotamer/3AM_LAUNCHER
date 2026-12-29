// Instalar, jugar, reparar y actualizar el launcher
const { app, ipcMain, shell } = require("electron");
const game = require("../game");
const cfg = require("../../config.json");
const installs = require("../installs");
const loaders = require("../loaders");
const store = require("../store");
const presence = require("../presence");
const api = require("../api");
const log = require("../log");
const crash = require("../crash");
const { parseJvmArgs } = require("../jvm");
const persist = require("../persist");
const path = require("path");
const repair = require("../repair");
const updater = require("../updater");
const { S, send, fail } = require("./estado");
const catalogo = require("./catalogo");
const soporte = require("./soporte");
const ajustes = require("./ajustes");
const ventana = require("../ventana");
const { ping } = require("../ping");

async function prepareRuntime(dir, meta, st) {
  const { loader, mc, lv } = await resolveRuntime(dir, meta);
  const javaMajor = await game.javaMajorFor(mc);
  const javaw = await game.ensureJavaFor(javaMajor, st);
  const versionIdLoader = await game.ensureLoader({ loader, mc, loaderVersion: lv, javaw, status: st });
  return { loader, mc, lv, javaw, javaMajor, versionIdLoader };
}

async function resolveRuntime(dir, meta) {
  const man = game.readManifest(dir);
  const m = meta || {};
  const loader = m.loader || (man.fabric && !man.neoforge ? "fabric" : "neoforge");
  const mc = m.mc_version || man.minecraft || cfg.minecraft;
  let lv = m.loader_version || installs.readMeta(dir)?.loaderVersion || (loader === "fabric" ? man.fabric : man.neoforge || cfg.neoforge);
  if (!lv && loader === "fabric") lv = await loaders.latestFabricLoader();

  return { loader, mc, lv };
}

// Instala o actualiza una versión del modpack. La última versión pública va a "latest"; las demás, a su propia carpeta.
ipcMain.handle("instance:install", async (_e, { code, name, versionId, version, revision, newest, previous, keepMine, reinstall, meta }) => {
  if (!S.me) return { ok: false, error: "Inicia sesión primero." };
  if (S.playing) return { ok: false, error: "Cierra Minecraft antes de instalar o actualizar." };
  if (S.installing) return { ok: false, error: "Ya hay una instalación en curso." };
  if (store.missingDir()) return { ok: false, error: catalogo.missingMsg() };
  const current = installs.list(code);
  const same = current.find((x) => x.versionId === versionId);
  if (reinstall && !same) return { ok: false, error: "Esa versión no está instalada." };
  const folder = same ? same.folder : newest ? "latest" : installs.folderName(version);
  const replacing = !same && folder === "latest" && current.some((x) => x.folder === "latest");
  if (replacing && previous !== "keep" && previous !== "delete") return { ok: false, error: "Elige qué hacer con la versión anterior." };
  S.installing = true;
  presence.installing(name || `instancia ${code}`);
  const st = (msg, pct, cancel) => send("status", { msg, pct, cancel });
  try {
    const info = await api.call("download", { query: { id: versionId } });
    const startedAt = Date.now();
    await game.installInstance(code, info, st, {
      folder, previous: replacing ? previous : null, keepMine, full: !!reinstall,
      meta: { name, versionId, version, revision: revision || 0, loaderVersion: (reinstall ? same.loaderVersion : meta?.loader_version) || null },
    });
    const dir = installs.dirOf(code, folder);
    soporte.dropStaleChangelog(dir, startedAt);
    // Deja listo Java y el loader para que "Jugar" abra el juego de inmediato.
    // Si esto falla, el modpack ya quedó instalado y "Jugar" lo reintenta.
    // Reinstalar repone solo el modpack: Java, Minecraft y el loader no se tocan.
    try { if (!reinstall) await prepareRuntime(dir, meta, st); }
    catch (e) { return { ok: true, warning: `El modpack se instaló, pero no se pudo preparar Minecraft todavía: ${e.message}` }; }
    return { ok: true };
  } catch (e) { return { ...fail(e), cancelled: e.cancelled }; }
  finally { S.installing = false; if (!S.playing) presence.menu(); }
});

// Errores que indican archivos dañados (un fallo causado por un mod no debe ofrecer la reparación)
const BROKEN = /Unexpected end of JSON|is not valid JSON|zip END header|ZipException|Invalid or corrupt jarfile|ClassNotFoundException: (net\.minecraft|net\.fabricmc|cpw\.mods)|Could not find or load main class|Module [\w.]+ not found/i;

let lastCrash = null;   // último cierre inesperado, para verlo o enviarlo a Soporte

ipcMain.handle("crash:open", () => {
  if (!lastCrash) return { ok: false, error: "No hay ningún informe." };
  shell.showItemInFolder(lastCrash.file);
  return { ok: true };
});

ipcMain.handle("crash:send", async (_e, { note }) => {
  if (!lastCrash) return { ok: false, error: "No hay ningún informe." };
  const head = `Cierre inesperado: ${lastCrash.info}`;
  const message = `${head}\n${String(note || "").trim()}`.trim().slice(0, 1000);
  const text = log.clean(crash.report(lastCrash.file, lastCrash.game, log.tail(4000)));
  try { await api.call("support", { method: "POST", body: { action: "send", type: "Reporte de Bugs", message, log: text } }); return { ok: true }; }
  catch (e) { return fail(e); }
});

ipcMain.handle("play", async (_e, { code, versionId, name, meta, server }) => {
  if (!S.me) return { ok: false, error: "Inicia sesión primero." };
  if (S.playing) return { ok: false, error: "Ya hay una instancia en ejecución." };
  if (S.installing) return { ok: false, error: "Espera a que termine la instalación." };
  if (store.missingDir()) return { ok: false, error: catalogo.missingMsg() };
  const found = installs.find(code, versionId);
  if (!found) return { ok: false, error: "Esta instancia no tiene ninguna versión instalada." };
  S.playing = true; S.playingCode = code; soporte.glogStart(code);
  const st = (msg, pct) => send("status", { msg, pct });
  let failedStart = false, broken = false;
  try {
    const dir = installs.dirOf(code, found.folder);
    const rt = await prepareRuntime(dir, meta, st);
    const s = ajustes.getSettings(code);
    const extra = parseJvmArgs(s.jvmArgs);
    if (extra.error) throw new Error("Argumentos de la JVM inválidos. Revisa los ajustes de la instancia o los globales (Opciones). " + extra.error);

    const session = persist.startSession(dir);
    st("Iniciando Minecraft", null);
    const startedAt = Date.now() - 2000;
    const proc = await game.launch({
      server, gameDir: dir, mc: rt.mc, nf: rt.lv, loader: rt.loader, versionId: rt.versionIdLoader, javaw: rt.javaw, javaMajor: rt.javaMajor, user: S.me.name,
      memory: `${s.ramMb}M`, minMemory: `${Math.min(2048, s.ramMb)}M`, extraJvmArgs: extra.args,
      onLog: (k, text) => {
        if (/Failed to start due to/.test(text)) failedStart = true;
        if (BROKEN.test(text)) broken = true;
        soporte.glogAdd(k, text);
      },
      onClose: async (c) => {
        // "playing" sigue activo mientras se guardan los datos: no se puede instalar ni volver a jugar
        let result = null;
        try { st("Guardando tus mundos y opciones", null); result = await persist.endSession(code, dir, found.versionId, session); }
        catch (e) { console.warn("[Datos] No se pudieron guardar:", e.message); result = { error: e.message }; }
        const file = crash.findCrash(dir, startedAt);
        lastCrash = file && {
          file, game: S.glog.lines.map((l) => l.s).join("\n"),
          info: `${name || `instancia ${code}`} ${found.version} | ${rt.loader} ${rt.lv} | Minecraft ${rt.mc}`,
        };
        soporte.glogEnd(); S.playing = false; S.playingCode = null; presence.menu();
        // Si algo salió mal, el launcher vuelve a aparecer aunque el jugador haya pedido que no
        if (!afterGame(s, c !== 0 || !!file || !!result?.error)) return;
        send("status", { msg: "", pct: null, done: true, repair: c !== 0 && broken ? { code, versionId: found.versionId } : null, data: { code, versionId: found.versionId, ...result }, crash: file ? { code, file: path.basename(file) } : null });
      },
    });
    if (proc) presence.playing({ name: name || `instancia ${code}`, mc: rt.mc, loader: rt.loader });
    if (!proc) { failedStart = true; throw new Error("No se pudo iniciar el juego. Revisa la consola de la instancia."); }
    if (s.maximize) ventana.maximize(proc.pid);
    if (s.hideLauncher) S.win?.hide();
    return { ok: true };
  } catch (e) {
    S.playing = false; S.playingCode = null;
    return { ...fail(e), repairable: failedStart || e instanceof SyntaxError || BROKEN.test(e.message) };
  }
});

// Qué hace el launcher cuando se cierra Minecraft. Devuelve false si se va a cerrar.
function afterGame(settings, failed) {
  if (!S.win) return true;
  if (settings.showLauncher || failed) {
    if (S.win.isMinimized()) S.win.restore();
    S.win.show(); S.win.focus();
  } else if (!S.win.isVisible()) { app.quit(); return false; }   // oculto y sin volver: no queda un proceso invisible
  return true;
}

ipcMain.handle("server:ping", async (_e, { address }) => ({ ok: true, ...(await ping(address)) }));

ipcMain.handle("persist:options", (_e, { code, versionId }) => {
  if (S.playing || S.installing) return { ok: false, error: "Espera a que termine la operación en curso." };
  try { persist.keepOptions(code, catalogo.installedDir(code, versionId)); return { ok: true }; }
  catch (e) { return { ok: false, error: "No se pudieron guardar las opciones: " + e.message }; }
});

ipcMain.handle("repair:run", async (_e, { code, versionId, meta }) => {
  if (!S.me) return { ok: false, error: "Inicia sesión primero." };
  if (S.playing) return { ok: false, error: "Cierra Minecraft antes de reparar." };
  if (S.installing) return { ok: false, error: "Espera a que termine la instalación." };
  const found = installs.find(code, versionId);
  if (!found) return { ok: false, error: "Esta instancia no está instalada." };
  S.installing = true;
  const st = (msg, pct) => send("repair-status", { msg, pct });
  try {
    const dir = installs.dirOf(code, found.folder);
    const { loader, mc, lv } = await resolveRuntime(dir, meta);
    const { shared, runtime } = game.dirs();
    const id = loader === "fabric" ? `fabric-loader-${lv}-${mc}` : `neoforge-${lv}`;
    let fixed = await repair.repairGame({ shared, runtime, mc, versionId: id, loader, javaMajor: await game.javaMajorFor(mc), findJava: game.findJava, status: st });
    st("Preparando Java y el loader", null);
    await prepareRuntime(dir, meta, st);
    st("Revisando los mods", null);
    const bad = await repair.damagedMods(dir);
    if (bad) {
      if (!found.versionId) throw new Error("Hay mods dañados, pero no se sabe de qué versión son. Vuelve a instalar la instancia.");
      const info = await api.call("download", { query: { id: found.versionId } });
      const { versionId: vid, version, revision, loaderVersion } = found;
      await game.installInstance(code, info, st, { folder: found.folder, previous: null, keepMine: true, meta: { versionId: vid, version, revision, loaderVersion } });
      fixed += bad;
    }
    return { ok: true, fixed };
  } catch (e) { return fail(e); }
  finally { S.installing = false; }
});

// ---- Actualización del launcher y novedades
ipcMain.handle("update:check", () => updater.check());
ipcMain.handle("update:download", () => (S.playing || S.installing || S.uploading ? { ok: false, error: "Cierra Minecraft o espera a que termine la instalación o la subida antes de actualizar." } : updater.download()));
ipcMain.handle("news:get", () => updater.news(S.freshInstall));
ipcMain.handle("news:seen", () => updater.markSeen());
