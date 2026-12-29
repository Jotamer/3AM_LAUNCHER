// Soporte, mensajes y foto de perfil
// SOPORTE Y MENSAJERIA
const MSG_MAX = 1000;

function openSupportPage() {
  $("#sp-text").value = "";
  $("#sp-reason-select").value = "Solicitud";
  $("#sp-other-wrapper").style.display = "none";
  $("#sp-other-text").value = "";
  $("#sp-log-row").hidden = true; $("#sp-log").checked = true;
  $("#sp-count").textContent = `0 / ${MSG_MAX}`;
  say("#sp-msg", "");
}

$("#sp-reason-select").onchange = (e) => {
  const value = e.target.value;
  $("#sp-other-wrapper").style.display = value === "OTRO" ? "block" : "none";
  $("#sp-log-row").hidden = value.toLowerCase() !== "reporte de bugs";
};

$("#sp-text").oninput = () => { $("#sp-count").textContent = `${$("#sp-text").value.length} / ${MSG_MAX}`; };

$("#sp-send").onclick = async () => {
  const message = $("#sp-text").value.trim();
  const selectVal = $("#sp-reason-select").value;
  let customReason = "";

  if (selectVal === "OTRO") {
    customReason = $("#sp-other-text").value.trim();
    if (customReason.length < 3) return say("#sp-msg", "Especifica el motivo de tu mensaje (mínimo 3 caracteres).", true);
  }

  if (message.length < 3) return say("#sp-msg", "Escribe tu mensaje antes de enviarlo.", true);
  
  const btn = $("#sp-send"); btn.disabled = true; say("#sp-msg", "Enviando…");
  const r = await L.support({ action: "send", message, type: selectVal === "OTRO" ? "Otro" : selectVal, typeDetail: customReason, attachLog: !$("#sp-log-row").hidden && $("#sp-log").checked });
  btn.disabled = false;
  if (r.ok) { 
    $("#sp-text").value = ""; 
    $("#sp-other-text").value = "";
    $("#sp-reason-select").value = "Solicitud";
    $("#sp-other-wrapper").style.display = "none";
    $("#sp-count").textContent = `0 / ${MSG_MAX}`; 
    say("#sp-msg", "Mensaje enviado a los administradores."); 
    return toast("Mensaje enviado a los administradores."); 
  }
  if (r.expired) return toLogin("Tu sesión expiró. Inicia sesión de nuevo.");
  say("#sp-msg", r.error, true);
};

let inboxUnread = 0, inboxSeen = null, inboxMsgs = [];
function paintInbox() {
  const b = $("#nav-support"); if (!b) return;
  const mod = me && me.role === "moderator", base = mod ? "MENSAJES" : "SOPORTE";
  const answers = !mod && repliesUnread > 0;
  b.classList.toggle("alert", (mod && inboxUnread > 0) || answers);          
  $("#inbox-label").textContent = mod && inboxUnread ? `${base} (${inboxUnread})` : answers ? `${base} (${repliesUnread})` : base;
  if (mod) b.dataset.tip = inboxUnread ? `Tienes ${inboxUnread} mensaje${inboxUnread === 1 ? "" : "s"} sin leer` : "No hay mensajes nuevos";
  else if (answers) b.dataset.tip = "Tienes respuestas de los moderadores";
  else delete b.dataset.tip;
}

async function checkInbox() {
  if (!me || me.role !== "moderator") return;
  const r = await L.support({ action: "unread" });
  if (!r.ok || !me) return;
  if (inboxSeen !== null && r.count > inboxSeen) ping("Nuevo mensaje de un jugador", "Revisa el botón MENSAJES.");
  inboxSeen = r.count; inboxUnread = r.count; paintInbox();
  if (!$("#view-inbox").hidden) loadInbox();
}

async function loadInbox(older) {
  const before = older === true && inboxMsgs.length ? inboxMsgs[inboxMsgs.length - 1].id : undefined;
  const r = await L.support({ action: "list", before });
  if (!r.ok) return r.expired ? toLogin("Tu sesión expiró. Inicia sesión de nuevo.") : say("#inbox-msg", r.error, true);
  let list = before ? inboxMsgs.concat(r.messages || []) : r.messages || [], more = r.more;
  // Al refrescar se conservan las páginas que ya se habían cargado con "Cargar más"
  while (!before && more && list.length < inboxMsgs.length) {
    const next = await L.support({ action: "list", before: list[list.length - 1].id });
    if (!next.ok || !next.messages?.length) break;
    list = list.concat(next.messages); more = next.more;
  }
  inboxMsgs = list;
  const count = await L.support({ action: "unread" });   // cuenta también los que no están en esta página
  inboxUnread = inboxSeen = count.ok ? count.count : inboxMsgs.filter((m) => !m.read_at).length; paintInbox();
  $("#inbox-readall").hidden = !inboxUnread;
  say("#inbox-msg", inboxMsgs.length ? "" : "No hay mensajes.");
  $("#inbox-list").innerHTML = inboxMsgs.map((m) => `<div class="mrow">
      <div class="mrow-l"><div class="mrow-t"><p class="px-h2">${esc(m.type || "Comentario/Idea")}</p>${m.read_at ? "" : '<span class="newtag">NUEVO</span>'}</div>${m.type_detail ? `<span class="muname">Motivo: ${esc(m.type_detail)}</span>` : ""}
      <span class="mrole">${roleHtml(m.role)}</span><span class="muname">${esc(m.username)}</span></div>
      <button class="play" type="button" data-id="${m.id}">VER MENSAJE</button></div>`).join("")
    + (more ? '<button class="play neutral full" type="button" id="inbox-more">CARGAR MAS</button>' : "");
}

$("#inbox-readall").onclick = async () => {
  const r = await L.support({ action: "markRead", all: true });
  if (!r.ok) return say("#inbox-msg", r.error, true);
  loadInbox();
};

$("#inbox-list").onclick = (e) => { if (e.target.closest("#inbox-more")) return loadInbox(true); const b = e.target.closest("button[data-id]"); if (b) openMessage(Number(b.dataset.id)); };

function openMessage(id) {
  const m = inboxMsgs.find((x) => x.id === id); if (!m) return;
  const d = openDialog(`<h3>${esc(m.type || "Comentario/Idea")}</h3>${m.type_detail ? `<p class="msgmeta">Motivo: ${esc(m.type_detail)}</p>` : ""}
    <p class="msgmeta">${roleHtml(m.role)} · ${esc(m.username)} · ${esc(new Date(m.created_at).toLocaleString("es"))}${m.read_at ? ` · Leído${m.read_by_name ? " por " + esc(m.read_by_name) : ""}` : ""}</p>
    <div class="msgview">${esc(m.message)}</div>
    ${m.reply ? `<p class="msgmeta">Respondido por ${esc(m.replied_by || "")}</p>` : ""}
    <textarea id="rp-text" class="px-in reply-box" rows="3" maxlength="1000" placeholder="Responder al jugador">${esc(m.reply || "")}</textarea><p id="rp-state" class="smsg"></p>
    <div class="btns"><button class="play" data-k="reply">Responder</button>${m.has_log ? '<button class="play neutral" data-k="log">Copiar log</button>' : ""}<button class="play danger" data-k="del">Eliminar</button><button class="play neutral" data-k="close">Cerrar</button></div>`);
  d.classList.add("wide");
  if (!m.read_at) L.support({ action: "markRead", ids: [id] }).then(() => loadInbox());   
  
  d.onclick = async (e) => {
    if (!d.contains(e.target)) return;
      e.stopPropagation();
      const k = e.target.closest("button[data-k]")?.dataset.k; if (!k) return;
      if (k === "close") return closeDialog("cancel");
      if (k === "log") return copyMessageLog(id);
      if (k === "reply") {
        const reply = $("#rp-text").value.trim();
        if (reply.length < 2) return say("#rp-state", "Escribe la respuesta.", true);
        const r = await L.support({ action: "reply", id, reply });
        if (!r.ok) return say("#rp-state", r.error, true);
        closeDialog("done"); toast("Respuesta enviada."); return loadInbox();
      }
      const c = await ask({ title: "Eliminar mensaje", text: "¿Eliminar este mensaje?", detail: "Se borra por completo y no se puede deshacer.",
        buttons: [{ key: "del", label: "ELIMINAR", cls: "danger" }, { key: "cancel", label: "CANCELAR", cls: "neutral" }], focus: "cancel" });
      if (c !== "del") return;
      const r = await L.support({ action: "delete", ids: [id] });
      if (!r.ok) return say("#inbox-msg", r.error, true);
      loadInbox();
    };
}

// IMAGENES DE PERFIL
const avatarCache = {}, avatarWait = {};     
const initialOf = (u) => (String(u.name || u.username || "?").trim().charAt(0) || "?").toUpperCase();
function avatarUrl(u) {
  if (u.avatar) return u.avatar;               
  const c = avatarCache[u.id];
  return c && c.v === u.avatar_v ? c.url : "";
}

const pfpHtml = (u, size) => { const url = avatarUrl(u); return url ? `<img class="pfp ${size}" src="${url}" alt="">` : `<span class="pfp ph ${size}">${esc(initialOf(u))}</span>`; };

async function wantAvatar(u) {
  if (!u || !u.avatar_v || u.avatar) return;
  const c = avatarCache[u.id]; if (c && c.v === u.avatar_v) return;
  const k = u.id + ":" + u.avatar_v; if (avatarWait[k]) return;
  avatarWait[k] = 1;
  const r = await L.avatar({ id: u.id });
  delete avatarWait[k];
  if (r.ok && r.image) {
    avatarCache[u.id] = { v: r.avatar_v || u.avatar_v, url: "data:image/png;base64," + r.image };
    if (me && u.id === me.id) L.setAccountAvatar({ id: me.id, dataUrl: avatarCache[u.id].url });
    repaintPfps();
  }
}

function paintSidebarPfp() { if (me) $("#nav-pfp").innerHTML = pfpHtml(me, "s28"); }

function repaintPfps() {
  paintSidebarPfp();
  if (!$("#view-home").hidden) renderOnline();
  if (!$("#view-profile").hidden && me) $("#pf-pfp").innerHTML = pfpHtml(me, "s80");
}

let pfFile = null;
$("#pf-pick").onclick = async () => {
  const r = await L.pickAvatar();
  if (r.ok && !r.canceled) { pfFile = r.path; $("#pf-pick span").textContent = r.name; say("#pf-msg", ""); }
};

$("#pf-save").onclick = async () => {
  if (!pfFile) return say("#pf-msg", "Elige primero una imagen (PNG o JPG).", true);
  const btn = $("#pf-save"); btn.disabled = true; say("#pf-msg", "Subiendo…");
  const r = await L.setAvatar({ path: pfFile });
  btn.disabled = false;
  if (!r.ok) return r.expired ? toLogin("Tu sesión expiró. Inicia sesión de nuevo.") : say("#pf-msg", r.error, true);
  me.avatar_v = r.avatar_v;
  avatarCache[me.id] = { v: r.avatar_v, url: "data:image/png;base64," + r.image };
  L.setAccountAvatar({ id: me.id, dataUrl: avatarCache[me.id].url });
  pfFile = null; $("#pf-pick span").textContent = "Subir imagen"; say("#pf-msg", "Foto de perfil actualizada.");
  repaintPfps();
};

// ---- Mis mensajes y las respuestas de los moderadores
let repliesUnread = 0;
$("#sp-mine").onclick = async () => {
  const r = await L.support({ action: "mine" });
  if (!r.ok) return say("#sp-msg", r.error, true);
  const rows = (r.messages || []).map((m) => `<div class="mine"><p class="msgmeta">${esc(m.type)} · ${esc(new Date(m.created_at).toLocaleString("es"))}</p><div class="msgview">${esc(m.message)}</div>${m.reply ? `<p class="msgmeta">${esc(m.replied_by || "Moderador")} respondió:</p><div class="msgview answer">${esc(m.reply)}</div>` : '<p class="msgmeta">Sin respuesta todavía.</p>'}</div>`).join("");
  const d = openDialog(`<h3>Mis mensajes</h3>${rows || "<p>Aún no has enviado mensajes.</p>"}<div class="btns"><button class="play" data-k="close">Cerrar</button></div>`);
  d.classList.add("wide");
  d.onclick = (e) => { e.stopPropagation(); if (e.target.closest("button[data-k]")) closeDialog("cancel"); };
  repliesUnread = 0; paintInbox();
};
