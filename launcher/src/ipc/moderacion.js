// Publicar, modificar y borrar (moderadores)
const { ipcMain, dialog } = require("electron");
const loaders = require("../loaders");
const cfg = require("../../config.json");
const store = require("../store");
const fs = require("fs");
const api = require("../api");
const { checkModpackZip } = require("../zipcheck");
const gh = require("../github");
const game = require("../game");
const { S, send, fail } = require("./estado");
const catalogo = require("./catalogo");

// ---- Versiones disponibles de cada loader (para el formulario de nueva instancia)
ipcMain.handle("loaders:list", async () => {
  try { return { ok: true, ...(await loaders.listAll()), defaults: { mc: cfg.minecraft, loader: "neoforge" } }; }
  catch (e) { return fail(e); }
});

// ---- Administración (el backend vuelve a comprobar el rol en cada llamada)
ipcMain.handle("admin:hasToken", () => !!store.loadSecret("gh-token"));
ipcMain.handle("admin:setToken", (_e, t) => {
  store.saveSecret("gh-token", String(t).trim());
  if (S.me) store.writeJson("launcher.json", { ...store.readJson("launcher.json", {}), tokenOwner: S.me.id });
  return true;
});
// Registro de cambios (opcional): cambiosModpack.md se sube como asset secundario del release de GitHub
const CHANGELOG_MAX = 512 * 1024, MD_TYPE = "text/markdown; charset=utf-8";
function checkChangelogFile(p) {
  if (!/\.md$/i.test(p)) throw new Error("El registro de cambios debe ser un archivo .md.");
  const st = fs.statSync(p);
  if (!st.isFile() || st.size === 0) throw new Error("El archivo del registro de cambios está vacío o no existe.");
  if (st.size > CHANGELOG_MAX) throw new Error("El registro de cambios pesa demasiado (máximo 512 KB).");
  return p;
}
ipcMain.handle("admin:pick", async (_e, a) => {
  const md = !!(a && a.kind === "md");
  const r = await dialog.showOpenDialog(S.win, { properties: ["openFile"], filters: [md ? { name: "Registro de cambios (.md)", extensions: ["md"] } : { name: "Modpack (.zip)", extensions: ["zip"] }] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle("admin:check", (_e, b) => api.call("publish", { method: "POST", body: { ...b, check: true } }).catch((e) => ({ error: e.message })));

// Subidas en curso: se avisa antes de cerrar el launcher

function tracked(fn) {
  return async (...args) => { S.uploading++; try { return await fn(...args); } finally { S.uploading--; } };
}

ipcMain.handle("admin:publish", tracked(async (_e, { name, code, version, testing, variant, file, changelogFile, loader, mcVersion, loaderVersion }) => {
  const st = (msg, pct) => send("admin-status", { msg, pct });
  try {
    if (!S.me || S.me.role !== "moderator") throw new Error("Solo los moderadores pueden subir instancias.");
    const token = store.loadSecret("gh-token");
    if (!token) throw new Error("Falta el token de GitHub.");

    checkModpackZip(file);
    if (changelogFile) checkChangelogFile(changelogFile);
    const label = `${testing ? "testing " : ""}${version}${variant === "optimizada" ? " Optimizada" : ""}`;
    const query = { name, code, version, testing: !!testing, variant, check: true };
    const chk = await api.call("publish", { method: "POST", body: query });
    if (chk.versionExists) throw new Error("Esa versión ya existe en esta instancia.");
    if (!chk.exists && !(loader && mcVersion && loaderVersion)) throw new Error("Elige el loader, la versión de Minecraft y la versión del loader para la instancia nueva.");

    st("Calculando huella SHA-256", null);
    const sha256 = await gh.sha256File(file);
    const size = fs.statSync(file).size;

    const tag = gh.tagFor(code, label);
    const rel = await gh.createRelease(token, tag, `${chk.name || name} ${label}`, !!testing);
    try {
      let changelogAssetId = null;
      if (changelogFile) {
        st("Subiendo el registro de cambios", null);
        changelogAssetId = (await gh.uploadAsset(token, rel.id, changelogFile, () => {}, "cambiosModpack.md", MD_TYPE)).id;
      }
      const asset = await gh.uploadAsset(token, rel.id, file, (p) => st("Subiendo a GitHub", p));

      st("Registrando versión", null);
      const res = await api.call("publish", { method: "POST", body: { name, code, version, testing: !!testing, variant, releaseTag: tag, assetId: asset.id, changelogAssetId, sha256, size, loader, mcVersion, loaderVersion } });
      return { ok: true, ...res };
    } catch (e) {
      // El release se borra solo si el servidor confirma que la versión NO quedó registrada
      const after = await api.call("publish", { method: "POST", body: query }).catch(() => null);
      if (after && !after.versionExists) await gh.deleteRelease(token, tag).catch(() => {});
      throw e;
    }
  } catch (e) { return fail(e); }
}));

// ---- Modificar / borrar instancias y versiones (solo moderadores; el backend lo comprueba de nuevo)
const needMod = () => {
  if (!S.me || S.me.role !== "moderator") throw new Error("Solo los moderadores pueden hacer esto.");
  const token = store.loadSecret("gh-token");
  if (!token) throw new Error("Falta el token de GitHub. Pégalo en \"Subir instancia\".");
  return token;
};

ipcMain.handle("admin:modify", tracked(async (_e, { code, versionId, version, releaseTag, name, serverAddress, loaderVersion, file, changelogFile }) => {
  const st = (msg, pct) => send("admin-status", { msg, pct });
  try {
    const token = needMod();
    if (file) checkModpackZip(file);
    if (changelogFile) checkChangelogFile(changelogFile);
    const body = { action: "modify", code, versionId };
    if (loaderVersion) body.loaderVersion = loaderVersion;
    if (name) body.name = name;
    if (serverAddress !== undefined) body.serverAddress = serverAddress;
    let uploaded = null, uploadedMd = null;
    const cleanup = async () => {
      if (uploaded) await gh.deleteAsset(token, uploaded.id).catch(() => {});
      if (uploadedMd) await gh.deleteAsset(token, uploadedMd.id).catch(() => {});
    };
    try {
      if (file || changelogFile) {
        const tag = releaseTag || gh.tagFor(code, version);
        const rel = await gh.getReleaseByTag(token, tag);
        if (!rel) throw new Error(`No se encontró el release ${tag} en GitHub.`);
        // Los archivos nuevos se suben con otro nombre y los viejos se borran solo cuando todo salió bien.
        if (changelogFile) {
          st("Subiendo el registro de cambios", null);
          uploadedMd = await gh.uploadAsset(token, rel.id, changelogFile, () => {}, `cambiosModpack-${Date.now()}.md`, MD_TYPE);
          body.changelogAssetId = uploadedMd.id;
        }
        if (file) {
          st("Calculando huella SHA-256", null);
          body.sha256 = await gh.sha256File(file);
          body.size = fs.statSync(file).size;
          uploaded = await gh.uploadAsset(token, rel.id, file, (p) => st("Subiendo a GitHub", p), `modpack-${Date.now()}.zip`);
          body.assetId = uploaded.id;
        }
      }
      st("Guardando cambios", null);
      var res = await api.call("manage", { method: "POST", body });
    } catch (e) { await cleanup(); throw e; }
    let warning = null;
    if (res.oldAssetId) await gh.deleteAsset(token, res.oldAssetId).catch(() => { warning = "Se guardó el cambio, pero no se pudo borrar el archivo anterior de GitHub."; });
    if (res.oldChangelogAssetId) await gh.deleteAsset(token, res.oldChangelogAssetId).catch(() => { warning = warning || "Se guardó el cambio, pero no se pudo borrar el registro de cambios anterior de GitHub."; });
    return { ok: true, ...res, warning };
  } catch (e) { return fail(e); }
}));

ipcMain.handle("admin:promote", async (_e, { code, versionId }) => {
  try {
    needMod();
    return { ok: true, ...(await api.call("manage", { method: "POST", body: { action: "promote", code, versionId } })) };
  } catch (e) { return fail(e); }
});

ipcMain.handle("admin:deleteVersion", async (_e, { code, versionId }) => {
  try {
    const token = needMod();
    const res = await api.call("manage", { method: "POST", body: { action: "deleteVersion", code, versionId } });
    let warning = null;
    try { await gh.deleteRelease(token, res.releaseTag || gh.tagFor(code, res.version)); }
    catch (e) { warning = `La versión se borró del sistema, pero no se pudo limpiar GitHub: ${e.message}`; }
    return { ok: true, ...res, warning };
  } catch (e) { return fail(e); }
});

ipcMain.handle("admin:deleteInstance", async (_e, { code }) => {
  try {
    const token = needMod();
    if (S.playing && String(S.playingCode) === String(code)) throw new Error("Cierra Minecraft antes de borrar esta instancia.");
    const res = await api.call("manage", { method: "POST", body: { action: "deleteInstance", code } });
    const failed = [];
    for (const v of res.versions || []) {
      try { await gh.deleteRelease(token, v.releaseTag || gh.tagFor(code, v.version)); } catch { failed.push(v.version); }
    }
    // Rastro local de este equipo (los demás equipos se limpian solos al actualizar el catálogo)
    const settings = store.readJson("settings.json", {}); delete settings[code]; store.writeJson("settings.json", settings);
    catalogo.noteTrash(game.removeInstance(code));
    return { ok: true, name: res.name, warning: failed.length ? `No se pudo limpiar GitHub para: ${failed.join(", ")}.` : null };
  } catch (e) { return fail(e); }
});
