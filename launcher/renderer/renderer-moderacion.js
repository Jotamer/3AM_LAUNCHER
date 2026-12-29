// Subir y modificar instancias (moderadores)
// ADMINISTRACION: CREACION DE INSTANCIAS
$("#btn-token").onclick = async () => {
  const t = $("#f-token").value.trim(); if (!t) return;
  await L.setToken(t); $("#f-token").value = ""; $("#gh-box").hidden = true;
};

// Subir instancia: se elige "Nueva instancia" o una existente de la lista
function fillUploadPick(keep) {
  const el = $("#f-pick");
  el.innerHTML = '<option value="new">Nueva instancia</option>' + instances.map((i) => `<option value="${i.code}">${i.code} - ${esc(i.name)}</option>`).join("");
  el.value = instances.some((i) => String(i.code) === String(keep)) ? String(keep) : "new";
  pickUpload();
}

function pickUpload() {
  const i = instances.find((x) => String(x.code) === $("#f-pick").value), isNew = !i;
  $("#row-name").hidden = $("#row-code").hidden = $("#loader-box").hidden = !isNew;
  $("#code-hint").textContent = "";
  if (isNew) {
    let code = 1; while (instances.some((x) => x.code === code)) code++;
    $("#f-code").value = code; $("#f-name").value = "";
    $("#row-lv").hidden = false; say("#loader-hint", "");
    if (LV) renderLoaderFields(); else loadLoaders();
    return;
  }
  $("#f-code").value = i.code; $("#f-name").value = i.name;
  $("#row-lv").hidden = !i.loader;
  if (!i.loader) return say("#loader-hint", "Instancia anterior sin loader guardado: usa el manifest.json del zip o la configuración del launcher.");
  say("#loader-hint", `${LOADER_NAMES[i.loader]} para Minecraft ${i.mc_version}. Cada versión del modpack puede usar su propia versión del loader.`);
  if (!LV) return loadLoaders();
  const d = LV[i.loader], cur = latest(i).loader_version || i.loader_version;
  const list = (!d ? [] : i.loader === "fabric" ? d.loaders : d.byMc[i.mc_version] || []).map((x) => ({ value: x.version, label: x.version + (x.beta ? " (beta)" : "") }));
  if (cur && !list.some((x) => x.value === cur)) list.unshift({ value: cur, label: cur });
  fill("#f-lv", list, cur);
}
$("#f-pick").onchange = pickUpload;

const LOADER_NAMES = { fabric: "Fabric", neoforge: "NeoForge" };
let LV = null;   
const fill = (sel, items, keep) => {
  const el = $(sel);
  el.innerHTML = items.map((x) => `<option value="${esc(x.value)}">${esc(x.label)}</option>`).join("");
  if (keep && items.some((x) => x.value === keep)) el.value = keep;
};

function renderLoaderFields() {
  if (!LV) return;
  const loader = $("#f-loader").value, d = LV[loader];
  if (!d) { fill("#f-mc", []); fill("#f-lv", []); return say("#loader-hint", `No se pudo leer la lista de ${LOADER_NAMES[loader]}: ${LV.errors[loader] || "sin datos"}`, true); }
  const prevMc = $("#f-mc").value;
  fill("#f-mc", d.mcVersions.map((v) => ({ value: v, label: v })), prevMc || LV.defaults.mc);
  renderLoaderVersions();
}

function renderLoaderVersions() {
  const loader = $("#f-loader").value, d = LV && LV[loader]; if (!d) return;
  const list = loader === "fabric" ? d.loaders : d.byMc[$("#f-mc").value] || [];
  fill("#f-lv", list.map((x) => ({ value: x.version, label: x.version + (x.beta ? " (beta)" : "") })));
  const stable = list.find((x) => !x.beta) || list[0];
  if (stable) $("#f-lv").value = stable.version;
  if (!$("#loader-box").hidden) say("#loader-hint", "");
}

async function loadLoaders() {
  if (!$("#loader-box").hidden) say("#loader-hint", "Cargando versiones disponibles…");
  const r = await L.loaders();
  if (!r.ok) return say("#loader-hint", "No se pudo leer las versiones: " + r.error, true);
  LV = r;
  if ($("#f-pick").value === "new") renderLoaderFields(); else pickUpload();
  if (!r.neoforge && !r.fabric) say("#loader-hint", "No se pudo conectar con las páginas de los loaders. Revisa tu conexión.", true);
}

$("#f-loader").onchange = renderLoaderFields;
$("#f-mc").onchange = renderLoaderVersions;

function setupDrop(box, pickBtn, onPath, kind) {
  box.ondragover = (e) => { e.preventDefault(); box.classList.add("over"); };
  box.ondragleave = () => box.classList.remove("over");
  box.ondrop = (e) => { e.preventDefault(); box.classList.remove("over"); const f = e.dataTransfer.files[0]; if (f) onPath(L.pathFor(f)); };
  pickBtn.onclick = async () => { const p = await L.pick({ kind }); if (p) onPath(p); };
}
const DROP_TXT = "Arrastra aquí el archivo .zip de la instancia";

function setFile(p) {
  if (!/\.zip$/i.test(p)) return say("#a-msg", "El archivo debe ser un .zip.", true);
  file = p; $("#drop").classList.add("has"); $("#drop-txt").textContent = p.split(/[\\/]/).pop();
}
setupDrop($("#drop"), $("#btn-pick"), setFile);

const MD_TXT = "Arrastra aquí cambiosModpack.md";
function setMd(p) {
  if (!/\.md$/i.test(p)) return say("#a-msg", "El registro de cambios debe ser un archivo .md.", true);
  mdFile = p; $("#drop-md").classList.add("has"); $("#drop-md-txt").textContent = p.split(/[\\/]/).pop(); $("#btn-clear-md").hidden = false;
}

function clearMd() { mdFile = null; $("#drop-md").classList.remove("has"); $("#drop-md-txt").textContent = MD_TXT; $("#btn-clear-md").hidden = true; }
setupDrop($("#drop-md"), $("#btn-pick-md"), setMd, "md");
$("#btn-clear-md").onclick = clearMd;

L.onAdminStatus((s) => progress(!$("#view-edit").hidden ? P_EDIT : P_PUB, s));

$("#btn-publish").onclick = async () => {
  const code = Number($("#f-code").value), name = $("#f-name").value.trim(), version = $("#f-ver").value.trim();
  const fail = (m) => say("#a-msg", m, true);
  if (!Number.isInteger(code) || code < 1) return fail("El código debe ser un número entero mayor que 0.");
  if (!name) return fail("Escribe el nombre de la instancia.");
  if (!/^\d+\.\d+\.\d+$/.test(version)) return fail('La versión debe verse como "1.1.1".');
  const testing = $("#f-test").getAttribute("aria-pressed") === "true";
  const variant = $("#f-opt").getAttribute("aria-pressed") === "true" ? "optimizada" : "normal";
  const label = `${testing ? "testing " : ""}${version}${variant === "optimizada" ? " Optimizada" : ""}`;
  if (!file) return fail("Arrastra un archivo .zip o elige uno.");
  const isNew = !$("#loader-box").hidden;
  const loader = $("#f-loader").value, mcVersion = $("#f-mc").value, loaderVersion = $("#f-lv").value;
  if (isNew && !(mcVersion && loaderVersion)) return fail("Elige la versión de Minecraft y la del loader (si la lista está vacía, revisa tu conexión).");
  if (isNew && variant === "optimizada") return fail("Primero publica la versión común; después su variante optimizada.");
  if (isNew && instances.some((x) => x.code === code)) return fail("Ese código ya está en uso. Elige la instancia en la lista.");
  $("#btn-publish").disabled = true; say("#a-msg", "Preparando…");
  const r = await L.publish({ name, code, version, testing, variant, file, changelogFile: mdFile, ...(isNew ? { loader, mcVersion, loaderVersion } : $("#row-lv").hidden ? {} : { loaderVersion }) });
  $("#btn-publish").disabled = false; $("#a-bar").hidden = true;
  if (!r.ok) return r.expired ? toLogin("Tu sesión expiró. Inicia sesión de nuevo.") : fail(r.error);
  say("#a-msg", r.created ? `Instancia nueva "${r.name}" publicada con la versión ${label}.` : `Versión ${label} agregada a "${r.name}".`);
  file = null; $("#drop").classList.remove("has"); $("#drop-txt").textContent = DROP_TXT; clearMd();
  $("#f-ver").value = ""; $("#f-test").setAttribute("aria-pressed", "false"); $("#f-opt").setAttribute("aria-pressed", "false"); await refresh(); fillUploadPick(isNew ? code : $("#f-pick").value);
};

// ADMINISTRACION: EDICION Y ELIMINACION DE INSTANCIAS
function openEdit(code) {
  const i = instances.find((x) => x.code === code); if (!i) return;
  sel = code; editFile = null; editMd = null; edit = { code, versionId: latest(i).id, name: i.name };
  showView("edit"); renderCards(); renderEdit();
  say("#e-msg", ""); $("#a-bar-e").hidden = true;
  if (!LV) loadLoaders().then(() => !$("#view-edit").hidden && renderEditLoader());
}

function renderEdit() {
  const i = instances.find((x) => x.code === edit.code); if (!i) return;
  $("#e-title").textContent = i.name;
  $("#e-name").value = edit.name ?? i.name;
  $("#e-server").value = edit.server ?? i.server_address ?? "";
  $("#e-code").innerHTML = instances.map((x) => `<option value="${x.code}"${x.code === i.code ? " selected" : ""}>${x.code}</option>`).join("");
  $("#e-ver").innerHTML = i.instance_versions.map((x) => `<option value="${x.id}"${x.id === edit.versionId ? " selected" : ""}>${esc(x.version)}</option>`).join("");
  $("#e-drop").classList.toggle("has", !!editFile);
  $("#e-drop-txt").textContent = editFile ? editFile.split(/[\\/]/).pop() : DROP_TXT;
  const cv = verOf(i, edit.versionId);
  $("#e-drop-md").classList.toggle("has", !!editMd);
  $("#e-drop-md-txt").textContent = editMd ? editMd.split(/[\\/]/).pop() : "Arrastra aquí cambiosModpack.md (opcional)";
  $("#e-md-hint").textContent = cv && cv.changelog_v ? "Esta versión ya tiene registro de cambios: subir uno nuevo lo reemplaza. No obliga a los jugadores a reinstalar." : "Esta versión no tiene registro de cambios: puedes agregarlo aquí sin tocar el .zip.";
  Icons.paint($("#view-edit"));
  $("#e-promote").hidden = !(cv && cv.channel === "testing");
  renderEditLoader();
  lockEdit();
}

function lockEdit() {
  ["#e-name", "#e-server", "#e-code", "#e-ver", "#btn-del", "#btn-mod", "#e-promote", "#e-pick", "#e-pick-md"].forEach((q) => ($(q).disabled = editBusy));
  const i = instances.find((x) => x.code === (edit && edit.code));
  $("#e-lv").disabled = editBusy || !(i && i.loader);
}

function renderEditLoader() {
  const i = instances.find((x) => x.code === edit.code); if (!i) return;
  const v = verOf(i, edit.versionId) || latest(i), sel$ = $("#e-lv");
  if (!i.loader) {
    sel$.innerHTML = '<option value="">Sin loader guardado</option>'; sel$.disabled = true;
    return say("#e-hint", "Instancia anterior sin loader guardado: usa el manifest.json del zip o la configuración del launcher. Aquí solo puedes reemplazar el .zip.");
  }
  const cur = v.loader_version || i.loader_version;
  const d = LV && LV[i.loader];
  let list = !d ? [] : i.loader === "fabric" ? d.loaders : d.byMc[i.mc_version] || [];
  list = list.map((x) => ({ value: x.version, label: x.version + (x.beta ? " (beta)" : "") }));
  if (cur && !list.some((x) => x.value === cur)) list.unshift({ value: cur, label: cur });
  fill("#e-lv", list, cur); sel$.disabled = editBusy;
  say("#e-hint", `${LOADER_NAMES[i.loader]} para Minecraft ${i.mc_version}. Los cambios se aplican solo a la versión ${v.version}.${d ? "" : " Cargando lista de versiones del loader…"}`);
}

$("#e-code").onchange = (e) => { const i = instances.find((x) => x.code === Number(e.target.value)); if (i) openEdit(i.code); };
$("#e-name").oninput = (e) => { edit.name = e.target.value; };
$("#e-server").oninput = (e) => { edit.server = e.target.value; };
$("#e-ver").onchange = (e) => { edit.versionId = Number(e.target.value); renderEdit(); };
setupDrop($("#e-drop"), $("#e-pick"), (p) => {
  if (!/\.zip$/i.test(p)) return say("#e-msg", "El archivo debe ser un .zip.", true);
  editFile = p; $("#e-drop").classList.add("has"); $("#e-drop-txt").textContent = p.split(/[\\/]/).pop();
});
setupDrop($("#e-drop-md"), $("#e-pick-md"), (p) => {
  if (!/\.md$/i.test(p)) return say("#e-msg", "El registro de cambios debe ser un archivo .md.", true);
  editMd = p; $("#e-drop-md").classList.add("has"); $("#e-drop-md-txt").textContent = p.split(/[\\/]/).pop();
}, "md");

async function editAction(fn) {
  editBusy = true; lockEdit(); say("#e-msg", "");
  try { return await fn(); } finally { editBusy = false; $("#a-bar-e").hidden = true; lockEdit(); }
}

const afterGone = async (msg, warn) => {   
  edit = null; sel = null; showView("instances"); await refresh(); renderCards(); toast(warn ? `${msg} ${warn}` : msg);
};

$("#btn-mod").onclick = () => editAction(async () => {
  const i = instances.find((x) => x.code === edit.code), v = i && verOf(i, edit.versionId); if (!v) return;
  const newLv = i.loader ? $("#e-lv").value : "", curLv = v.loader_version || i.loader_version;
  const lvChanged = !!newLv && newLv !== curLv;
  const name = $("#e-name").value.trim();
  if (!name) return say("#e-msg", "El nombre no puede quedar vacío.", true);
  const nameChanged = name !== i.name;
  const address = $("#e-server").value.trim();
  const addressChanged = address !== (i.server_address || "");
  if (address && !/^[A-Za-z0-9.-]{1,253}(:\d{1,5})?$/.test(address)) return say("#e-msg", "Dirección del servidor inválida (ejemplo: play.ejemplo.com:25565).", true);
  if (!lvChanged && !editFile && !editMd && !nameChanged && !addressChanged) return say("#e-msg", "No hay cambios que guardar.", true);
  const changedMd = !!editMd;
  const r = await L.modify({ code: i.code, versionId: v.id, version: v.version, releaseTag: v.release_tag, name: nameChanged ? name : undefined, serverAddress: addressChanged ? address : undefined, loaderVersion: lvChanged ? newLv : undefined, file: editFile, changelogFile: editMd });
  if (!r.ok) return r.expired ? toLogin("Tu sesión expiró. Inicia sesión de nuevo.") : say("#e-msg", r.error, true);
  editFile = null; editMd = null;
  await refresh(); renderEdit();
  say("#e-msg", r.warning || `Versión ${v.version} modificada.${changedMd ? " Registro de cambios actualizado." : ""}${r.replaced ? " Los jugadores que ya la tengan verán \"Actualizar Instancia\"." : ""}`, !!r.warning);
});

document.querySelectorAll(".toggle").forEach((b) => (b.onclick = () => b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"))));

$("#e-promote").onclick = () => editAction(async () => {
  const i = instances.find((x) => x.code === edit.code), v = i && verOf(i, edit.versionId); if (!v) return;
  const a = await ask({ title: "Publicar para todos", text: `¿Publicar la versión ${v.number} para todos los jugadores?`, detail: "Deja de ser testing (también su variante optimizada). No se vuelve a subir ningún archivo.", focus: "cancel",
    buttons: [{ key: "cancel", label: "CANCELAR", cls: "neutral" }, { key: "go", label: "PUBLICAR" }] });
  if (a !== "go") return;
  const r = await L.promote({ code: i.code, versionId: v.id });
  if (!r.ok) return say("#e-msg", r.error, true);
  await refresh(); renderEdit();
  say("#e-msg", `La versión ${v.number} ya es pública.`);
});

$("#btn-del").onclick = () => editAction(async () => {
  const i = instances.find((x) => x.code === edit.code), v = i && verOf(i, edit.versionId); if (!v) return;
  const only = i.instance_versions.length === 1;
  const r = await ask({
    title: "Borrar", text: "Confirma que deseas eliminar esta instancia o versión especificada de la instancia.",
    detail: `Instancia: ${i.name} (código ${i.code}). Versión: ${v.version}.`, stack: true, focus: "cancel",
    buttons: [
      { key: "instance", label: "BORRAR INSTANCIA", cls: "danger", desc: "Esta opción eliminará todas las versiones de la instancia y cualquier rastro de esta, tanto en el equipo del usuario como en la base de datos y en GitHub, liberando el código de la instancia para poder registrar un nuevo modpack con el código de la instancia borrada." },
      { key: "version", label: "BORRAR VERSIÓN", cls: "danger", desc: "Este botón solo eliminará la versión de la instancia especificada en la ventana anterior. Las demás versiones de la instancia se mantendrán intactas." + (only ? " Es la única versión que tiene: la instancia también se eliminará." : "") },
      { key: "cancel", label: "CANCELAR", cls: "neutral", desc: "Simplemente te devuelve a la ventana anterior sin modificar nada." },
    ],
  });
  if (r !== "instance" && r !== "version") return;
  if (r === "instance" && !(await confirmName(i.name))) return;
  say("#e-msg", "Borrando…");
  if (r === "instance") {
    const w = await L.deleteInstance({ code: i.code });
    if (!w.ok) return w.expired ? toLogin("Tu sesión expiró. Inicia sesión de nuevo.") : say("#e-msg", w.error, true);
    return afterGone(`Instancia "${w.name}" eliminada. El código ${i.code} quedó libre.`, w.warning);
  }
  const w = await L.deleteVersion({ code: i.code, versionId: v.id });
  if (!w.ok) return w.expired ? toLogin("Tu sesión expiró. Inicia sesión de nuevo.") : say("#e-msg", w.error, true);
  if (w.instanceDeleted) return afterGone(`Versión ${v.version} eliminada. Era la única, así que la instancia también se eliminó.`, w.warning);
  edit.versionId = null;
  await refresh();
  const again = instances.find((x) => x.code === i.code);
  if (!again) return afterGone(`Versión ${v.version} eliminada.`, w.warning);
  edit.versionId = latest(again).id; renderEdit();
  say("#e-msg", w.warning || `Versión ${v.version} eliminada.`, !!w.warning);
});
