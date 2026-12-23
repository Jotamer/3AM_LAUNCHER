// Reparación, versiones instaladas, confirmaciones, novedades y actualización del launcher.
// Se carga antes que renderer.js; sus funciones se llaman cuando la interfaz ya está lista.

// ---- Solucionador de problemas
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

// ---- Versiones instaladas
async function openInstalls(i) {
  const rows = installsOf(i).map((x) => `<div class="vrow"><span><b>${esc(x.version)}</b><small>Carpeta ${esc(x.folder)} · <em data-size="${esc(x.folder)}">calculando…</em></small></span>
    <button class="ghost" data-k="open" data-f="${esc(x.folder)}">Abrir</button><button class="ghost del" data-k="del" data-f="${esc(x.folder)}">Eliminar</button></div>`).join("");
  const d = openDialog(`<h3>Versiones instaladas</h3><p class="muted">${esc(i.name)}</p>${rows || '<p>No hay versiones instaladas.</p>'}<div class="btns"><button class="play" data-k="close">Cerrar</button></div>`);
  d.classList.add("wide");
  d.onclick = async (e) => {
    e.stopPropagation();
    const b = e.target.closest("button[data-k]"); if (!b) return;
    const k = b.dataset.k, folder = b.dataset.f;
    if (k === "close") return closeDialog("cancel");
    if (k === "open") { const r = await L.openFolder({ code: i.code, folder }); return r.ok ? null : toast(r.error); }
    const x = installsOf(i).find((y) => y.folder === folder);
    const a = await ask({ title: "Eliminar version", text: `¿Eliminar la versión ${x.version} de tu equipo?`, detail: "Se borran sus mods, mundos, capturas y ajustes. No se puede deshacer.",
      buttons: [{ key: "del", label: "ELIMINAR", cls: "danger" }, { key: "cancel", label: "CANCELAR", cls: "neutral" }], focus: "cancel" });
    if (a !== "del") return;
    const r = await L.deleteInstall({ code: i.code, folder });
    if (!r.ok) return toast(r.error);
    delete picked[i.code];
    await refresh(); renderDetail(); toast(`Versión ${x.version} eliminada.`);
  };
  const r = await L.installSizes({ code: i.code });
  d.querySelectorAll("[data-size]").forEach((el) => { el.textContent = `${Math.round((r.sizes[el.dataset.size] || 0) / 1048576)} MB`; });
}

// ---- Borrar una instancia completa: hay que escribir su nombre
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

// ---- Novedades y actualización del launcher
async function showNews() {
  const text = await L.news();
  if (!text) return;
  const d = openDialog(`<h3>Novedades del launcher</h3><div class="md">${Markdown.render(text)}</div><div class="btns"><button class="play" data-k="close">Entendido</button></div>`);
  d.classList.add("wide");
  d.onclick = (e) => { e.stopPropagation(); if (e.target.closest("button[data-k]")) closeDialog("cancel"); };
  await new Promise((res) => (dlgDone = res));
  await L.newsSeen();
}

let updateShown = false;
L.onUpdate((u) => {
  if (u.state === "available" && !updateShown) {
    updateShown = true;
    ask({ title: "Actualizacion disponible", text: `Hay una nueva versión del launcher (${u.version}).`, detail: "Se descarga, se instala y el launcher se vuelve a abrir solo.",
      buttons: [{ key: "later", label: "MAS TARDE", cls: "neutral" }, { key: "go", label: "ACTUALIZAR" }], focus: "go" }).then(async (a) => {
      if (a !== "go") return;
      openDialog(`<h3>Actualizando el launcher</h3><div class="bar indet" id="up-bar"><i id="up-fill"></i></div><p id="up-msg" class="smsg">Descargando…</p>`);
      dlgLocked = true;
      const r = await L.downloadUpdate();
      if (!r.ok) { dlgLocked = false; closeDialog("cancel"); toast(r.error); }
    });
  } else if (u.state === "downloading" && $("#up-bar")) progress({ bar: "#up-bar", fill: "#up-fill", txt: "#up-msg" }, { msg: "Descargando actualización", pct: u.pct });
  else if (u.state === "error" && $("#up-bar")) { dlgLocked = false; closeDialog("cancel"); toast("No se pudo actualizar: " + u.error); }
});
