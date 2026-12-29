function offerRepair(i, versionId) {
  const d = openDialog(`<h3>Error al iniciar Minecraft</h3>
    <p>Se detectó un error al inicializar Minecraft. Puede haber archivos vacíos o a medio descargar.</p>
    <p class="muted">La reparación no toca tus mundos ni tu configuración.</p>
    <div class="btns"><button class="play neutral" data-k="close">Cerrar</button><button class="play" data-k="fix">Solucionar problemas</button></div>`);
  d.onclick = (e) => {
    e.stopPropagation();
    const k = e.target.closest("button[data-k]")?.dataset.k;
    if (k === "close") closeDialog("cancel");
    if (k === "fix") openRepair(i, versionId);
  };
}

async function openRepair(i, versionId) {
  const d = openDialog(`<h3>Reparando ${esc(i.name)}</h3>
    <div class="bar indet" id="rp-bar"><i id="rp-fill"></i></div><p id="rp-msg" class="smsg">Preparando…</p>
    <div class="btns" id="rp-btns"></div>`);
  d.onclick = (e) => { e.stopPropagation(); if (e.target.closest("button[data-k]")) closeDialog("cancel"); };
  dlgLocked = true;
  const target = installsOf(i).find((x) => idOf(x) === versionId) || defaultInstall(i);
  const meta = { mc_version: i.mc_version, loader: i.loader, loader_version: target ? lvOf(i, target) : i.loader_version };
  const r = await L.repair({ code: i.code, versionId, meta });
  dlgLocked = false;
  if (!$("#rp-msg")) return;
  $("#rp-bar").hidden = true;
  say("#rp-msg", !r.ok ? r.error : r.fixed ? `Listo: se corrigieron ${r.fixed} archivo(s). Ya puedes volver a jugar.` : "No se encontraron archivos dañados. Si el error sigue, envía un reporte de bugs desde Soporte.", !r.ok);
  $("#rp-btns").innerHTML = '<button class="play" data-k="close">Cerrar</button>';
}
L.onRepairStatus((s) => { if ($("#rp-bar")) progress({ bar: "#rp-bar", fill: "#rp-fill", txt: "#rp-msg" }, s); });

function confirmName(name) {
  const d = openDialog(`<h3>Borrar instancia</h3><p>Se borrarán todas sus versiones. Para confirmar, escribe el nombre: <b id="cn-name"></b></p>
    <input id="cn-in" class="px-in" type="text" autocomplete="off">
    <div class="btns"><button class="play neutral" data-k="cancel">Cancelar</button><button id="cn-ok" class="play danger" data-k="ok" disabled>Borrar instancia</button></div>`);
  $("#cn-name").textContent = name;
  $("#cn-in").oninput = () => { $("#cn-ok").disabled = $("#cn-in").value.trim() !== name.trim(); };
  d.onclick = (e) => { e.stopPropagation(); const b = e.target.closest("button[data-k]"); if (b && !b.disabled) closeDialog(b.dataset.k); };
  $("#cn-in").focus();
  return new Promise((res) => (dlgDone = (v) => res(v === "ok")));
}

async function copyMessageLog(id) {
  const r = await L.support({ action: "log", id });
  if (!r.ok || !r.log) return toast(r.error || "Este mensaje no tiene registro adjunto.");
  try { await navigator.clipboard.writeText(r.log); toast("Registro copiado."); } catch { toast("No se pudo copiar."); }
}

async function afterSession(data) {
  if (data.error) return toast("No se pudieron guardar tus mundos y opciones: " + data.error);
  if (data.skipped?.length) toast(`"${data.skipped.join(", ")}" no se copió a persistent_data: hay una copia de una versión más nueva.`);
  if (!data.optionsChanged) return;
  const a = await ask({ title: "Tus opciones cambiaron", text: "¿Quieres que sean tus opciones permanentes en este modpack?", detail: "Se usarán en sus otras versiones y en las que descargues.",
    buttons: [{ key: "no", label: "NO", cls: "neutral" }, { key: "yes", label: "SI, GUARDARLAS" }], focus: "yes" });
  if (a !== "yes") return;
  const r = await L.keepOptions({ code: data.code, versionId: data.versionId });
  toast(r.ok ? "Opciones guardadas." : r.error);
}

let trashOpen = false;
async function noticeTrash(list) {
  if (!list?.length || trashOpen || !$("#overlay").hidden) return;
  trashOpen = true;
  const a = await ask({ title: "Instancias retiradas", text: `Se quitaron del servidor: ${list.map((t) => t.name).join(", ")}.`, detail: "Tus archivos y mundos están a salvo en la carpeta _eliminadas.",
    buttons: [{ key: "delete", label: "ELIMINAR", cls: "danger" }, { key: "open", label: "ABRIR CARPETA", cls: "neutral" }, { key: "keep", label: "CONSERVAR" }], focus: "keep" });
  if (a === "open" || a === "keep" || a === "delete") {
    if (a === "open") await L.trashResolve({ action: "open" });
    await L.trashResolve({ action: a === "delete" ? "delete" : "keep" });
  }
  trashOpen = false;
}

async function showNews() {
  const text = await L.news();
  if (!text) return;
  const d = openDialog(`<h3>Novedades del launcher</h3><div class="md">${Markdown.render(text)}</div><div class="btns"><button class="play" data-k="close">Entendido</button></div>`);
  d.classList.add("wide");
  d.onclick = (e) => { e.stopPropagation(); if (e.target.closest("button[data-k]")) closeDialog("cancel"); };
  await new Promise((res) => (dlgDone = res));
  await L.newsSeen();
}


document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => e.preventDefault());


let updateShown = false;
async function offerUpdate(version) {
  if (!$("#overlay").hidden) return setTimeout(() => offerUpdate(version), 1500);
  const a = await ask({ title: "Actualizacion disponible", text: `Hay una nueva versión del launcher (${version}).`, detail: "Se descarga, se instala y el launcher se vuelve a abrir solo.",
    buttons: [{ key: "later", label: "MAS TARDE", cls: "neutral" }, { key: "go", label: "ACTUALIZAR" }], focus: "go" });
  if (a !== "go") return a !== "later" && !$("#overlay").hidden ? offerUpdate(version) : null;
  openDialog(`<h3>Actualizando el launcher</h3><div class="bar indet" id="up-bar"><i id="up-fill"></i></div><p id="up-msg" class="smsg">Descargando…</p>`);
  dlgLocked = true;
  const r = await L.downloadUpdate();
  if (!r.ok) { dlgLocked = false; closeDialog("cancel"); toast(r.error); }
}
L.onUpdate((u) => {
  if (u.state === "available" && !updateShown) { updateShown = true; offerUpdate(u.version); }
  else if (u.state === "downloading" && $("#up-bar")) progress({ bar: "#up-bar", fill: "#up-fill", txt: "#up-msg" }, { msg: "Descargando actualización", pct: u.pct });
  else if (u.state === "error" && $("#up-bar")) { dlgLocked = false; closeDialog("cancel"); toast("No se pudo actualizar: " + u.error); }
});
L.checkUpdate();

function offerCrash(i, file) {
  const d = openDialog(`<h3>Minecraft se cerró con un error</h3><p>Se generó un informe en ${esc(i.name)}.</p><p class="muted" id="cr-file"></p>
    <textarea id="cr-note" class="px-in" rows="3" maxlength="700" placeholder="¿Qué estabas haciendo? (opcional)"></textarea>
    <p class="muted">Al enviarlo se adjuntan el informe y los registros, sin tokens ni tu carpeta personal.</p><p id="cr-msg" class="smsg"></p>
    <div class="btns"><button class="play neutral" data-k="close">Cerrar</button><button class="play neutral" data-k="open">Ver informe</button><button id="cr-send" class="play" data-k="send">Enviar reporte</button></div>`);
  $("#cr-file").textContent = file;
  d.onclick = async (e) => {
    e.stopPropagation();
    const b = e.target.closest("button[data-k]"); if (!b || b.disabled) return;
    if (b.dataset.k === "close") return closeDialog("cancel");
    if (b.dataset.k === "open") { const r = await L.openCrash(); return r.ok ? null : toast(r.error); }
    b.disabled = true; say("#cr-msg", "Enviando…");
    const r = await L.sendCrash({ note: $("#cr-note").value });
    if (!r.ok) { b.disabled = false; return say("#cr-msg", r.error, true); }
    closeDialog("done"); toast("Reporte enviado. Gracias.");
  };
}

let missingSeen = false;
async function noticeMissingDir(dir) {
  if (!dir) { missingSeen = false; return; }
  if (missingSeen || !$("#overlay").hidden) return;
  missingSeen = true;
  const a = await ask({ title: "No se encuentra la carpeta", text: `No se puede acceder a ${dir}.`, detail: "Si está en un disco externo, conéctalo y pulsa Reintentar. No hace falta volver a descargar nada.", stack: true,
    buttons: [{ key: "retry", label: "REINTENTAR" }, { key: "default", label: "USAR LA CARPETA PREDETERMINADA", cls: "neutral" }, { key: "close", label: "CERRAR", cls: "neutral" }], focus: "retry" });
  if (a === "default") await L.useDefaultDir();
  if (a === "retry") missingSeen = false;
  if (a === "retry" || a === "default") refresh();
}

function forcePassword() {
  const d = openDialog(`<h3>Cambia tu contraseña</h3><p>Estás usando una contraseña temporal. Elige una nueva para continuar.</p>
    <input id="fp-cur" class="px-in" type="password" placeholder="Contraseña temporal" autocomplete="off">
    <input id="fp-new" class="px-in" type="password" placeholder="Nueva contraseña (mínimo 8)" maxlength="72" autocomplete="off">
    <input id="fp-two" class="px-in" type="password" placeholder="Repite la nueva contraseña" maxlength="72" autocomplete="off">
    <p id="fp-msg" class="smsg"></p><div class="btns"><button class="play neutral" data-k="logout">Cerrar sesión</button><button class="play" data-k="ok">Cambiar</button></div>`);
  dlgLocked = true;
  return new Promise((resolve) => {
    const done = (ok) => { dlgLocked = false; closeDialog("done"); resolve(ok); };
    d.onclick = async (e) => {
      e.stopPropagation();
      const k = e.target.closest("button[data-k]")?.dataset.k;
      if (k === "logout") { done(false); return toLogin(); }
      if (k !== "ok") return;
      const current = $("#fp-cur").value, newPassword = $("#fp-new").value;
      if (newPassword.length < 8) return say("#fp-msg", "La nueva contraseña debe tener al menos 8 caracteres.", true);
      if (newPassword !== $("#fp-two").value) return say("#fp-msg", "Las contraseñas nuevas no coinciden.", true);
      const r = await L.users({ action: "changePassword", current, newPassword });
      if (!r.ok) return say("#fp-msg", r.error, true);
      me.mustChange = false; done(true); toast("Contraseña actualizada.");
    };
    $("#fp-cur").focus();
  });
}

function askDiscord(name, current) {
  const d = openDialog(`<h3>Discord de la cuenta</h3><p id="dc-who"></p><input id="dc-in" class="px-in" type="text" maxlength="37" placeholder="usuario de Discord">
    <div class="btns"><button class="play neutral" data-k="cancel">Cancelar</button><button class="play" data-k="ok">Guardar</button></div>`);
  $("#dc-who").textContent = name;
  $("#dc-in").value = current || "";
  d.onclick = (e) => { e.stopPropagation(); const k = e.target.closest("button[data-k]")?.dataset.k; if (k) closeDialog(k === "ok" ? "ok:" + $("#dc-in").value.trim() : "cancel"); };
  return new Promise((res) => (dlgDone = (v) => res(String(v).startsWith("ok:") ? v.slice(3) : null)));
}
