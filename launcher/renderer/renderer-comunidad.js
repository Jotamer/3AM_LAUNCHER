// Changelogs del launcher, insignias y perfiles de usuario

// ---- Changelogs del launcher
let news = null;   // { list: [{ version, date, text }], offline }

async function loadNews() {
  const r = await L.releases();
  if (r.ok && Array.isArray(r.list)) news = r;
  return r;
}

const dateText = (d) => (d ? new Date(d).toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric" }) : "");
const newsBrand = () => `<div class="cl-brand"><img data-logo src="${Theme.logo}" alt=""><span>3AM STUDIOS<br>LAUNCHER</span></div>`;

function paintChanges(error) {
  const box = $("#changes-list");
  const list = news?.list || [];
  $("#changes-note").textContent = news?.offline && list.length ? "Sin conexión con GitHub: se muestra lo guardado en este equipo." : "";
  if (!list.length) { box.innerHTML = `<p class="cl-empty">${esc(error || (news ? "Todavía no hay cambios publicados." : "Cargando…"))}</p>`; return; }
  box.innerHTML = `<div class="cl-list">${list.map((r) => `<article class="cl-card">
      ${newsBrand()}
      <div class="cl-body">
        <h3 class="px-h2">CHANGELOG VERSION ${esc(r.version)}</h3>
        ${r.date ? `<p class="cl-date">${esc(dateText(r.date))}</p>` : ""}
        <p class="cl-prev">${esc(preview(r.text) || "Este lanzamiento no tiene notas.")}</p>
        <button type="button" class="play sm" data-rel="${esc(r.version)}"${r.text ? "" : " disabled"}>CHANGELOG COMPLETO</button>
      </div></article>`).join("")}</div>`;
}

async function renderChanges() {
  paintChanges();
  const r = await loadNews();
  paintChanges(r.ok ? "" : r.error);
}

function openRelease(version) {
  const r = news?.list.find((x) => x.version === version);
  if (!r) return;
  const d = openDialog(`<h3>Launcher ${esc(r.version)}</h3>${r.date ? `<p class="muted">${esc(dateText(r.date))}</p>` : ""}<div class="md">${Markdown.render(r.text)}</div><div class="btns"><button class="play" data-k="close">Cerrar</button></div>`);
  d.classList.add("wide");
  d.onclick = (e) => {
    const a = e.target.closest("a[data-href]");
    if (a) { e.preventDefault(); return L.openUrl(a.dataset.href); }
    if (e.target.closest("button[data-k]")) closeDialog("cancel");
  };
  d.querySelector("button[data-k]").focus();
}
$("#changes-list").onclick = (e) => { const b = e.target.closest("[data-rel]"); if (b) openRelease(b.dataset.rel); };

// Bloque de Inicio: el último cambio publicado
let homeNewsKey = "";
async function renderHomeNews() {
  if (!news) await loadNews();
  else loadNews().then(() => paintHomeNews());
  paintHomeNews();
}
function paintHomeNews() {
  const last = news?.list.find((r) => r.text);
  const key = last ? `${last.version}:${last.text}` : "";
  $("#home-news").hidden = !last;
  if (!last || key === homeNewsKey) return;   // no se redibuja si no cambió: conserva el desplazamiento
  homeNewsKey = key;
  $("#hn-title").textContent = `NOVEDADES DEL LAUNCHER ${last.version}`;
  $("#hn-body").innerHTML = Markdown.render(last.text);
  $("#hn-open").dataset.rel = last.version;
}
$("#hn-body").onclick = (e) => { const a = e.target.closest("a[data-href]"); if (a) { e.preventDefault(); L.openUrl(a.dataset.href); } };
$("#hn-open").onclick = async (e) => {
  const version = e.currentTarget.dataset.rel;
  goto("changes");
  openRelease(version);
};

// ---- Insignias
const BADGE_TYPES = { played_event: "Jugó", won_event: "Ganó", hosted_event: "Colaboró/Hosteó" };
const badgeImages = {};   // { id: dataUrl }

async function paintBadgeImages(root) {
  for (const img of root.querySelectorAll("img[data-badge]")) {
    const key = img.dataset.badge;
    if (!badgeImages[key]) {
      const r = await L.badges({ action: "image", id: Number(key) });
      if (r.ok && r.image) badgeImages[key] = "data:image/png;base64," + r.image;
    }
    if (badgeImages[key]) img.src = badgeImages[key];
  }
}
const badgeTitle = (x) => `${BADGE_TYPES[x.badge_type] || ""} ${x.event_name}`;

// Ventana con el perfil de un usuario conectado
async function openProfile(u) {
  if (!u) return;
  const head = (user) => `<div class="pf-head">${pfpHtml(user, "s80")}<div><h3 class="nm">${esc(user.username)}</h3><p class="prole">${roleHtml(user.role)}</p></div></div>`;
  const d = openDialog(`${head(u)}<p class="sl">Insignias</p><div id="pf-badges" class="badges"><p class="muted">Cargando…</p></div><div class="btns"><button class="play" data-k="close">Cerrar</button></div>`);
  d.onclick = (e) => { e.stopPropagation(); if (e.target.closest("button[data-k]")) closeDialog("cancel"); };
  $("#overlay").onclick = (e) => { if (e.target === $("#overlay")) closeDialog("cancel"); };
  d.querySelector("button[data-k]").focus();
  wantAvatar(u).then(() => {
    const el = d.querySelector(".pf-head .pfp");
    if (el && avatarUrl(u)) el.outerHTML = pfpHtml(u, "s80");
  });
  const box = $("#pf-badges");
  const r = await L.badges({ action: "profile", userId: u.id });
  if (!box.isConnected) return;   // ya se cerró la ventana
  if (!r.ok) { box.innerHTML = `<p class="bad">${esc(r.error)}</p>`; return; }
  box.innerHTML = r.badges.length
    ? r.badges.map((x) => `<div class="badge" tabindex="0" data-tip="${esc(`${x.name}: ${x.description || badgeTitle(x)}`)}">
        <img data-badge="${x.id}" alt=""><b>${esc(x.name)}</b><small>${esc(badgeTitle(x))}</small></div>`).join("")
    : '<p class="muted">Todavía no tiene insignias.</p>';
  paintBadgeImages(box);
}

// Panel de moderadores, dentro de Perfil
let draftImage = null, badgeList = [];

function renderBadgeAdmin() {
  const mod = me?.role === "moderator";
  $("#badge-admin").hidden = !mod;
  if (!mod) return;
  fillEvents(); loadBadges();
}

// Instancias activas. Se guarda solo el nombre, así la insignia sobrevive si la instancia se borra.
function fillEvents() {
  const sel2 = $("#bd-event"), before = sel2.value;
  sel2.innerHTML = '<option value="">Elige una instancia…</option>' + instances.map((i) => `<option value="${esc(i.name)}">${esc(i.name)}</option>`).join("");
  sel2.value = before;
  if (sel2.selectedIndex < 0) sel2.value = "";
}

$("#bd-desc").oninput = () => ($("#bd-count").textContent = `${$("#bd-desc").value.length} / 50`);
$("#bd-pick").onclick = async () => {
  const r = await L.pickBadge();
  if (!r.ok) return say("#bd-msg", r.error, true);
  if (r.canceled) return;
  draftImage = r.image;
  $("#bd-preview").src = "data:image/png;base64," + r.image; $("#bd-preview").hidden = false;
  $("#bd-pick span").textContent = r.name; say("#bd-msg", "");
};

$("#bd-create").onclick = async (e) => {
  const body = { action: "create", name: $("#bd-name").value.trim(), description: $("#bd-desc").value.trim(), type: $("#bd-type").value, eventName: $("#bd-event").value, image: draftImage };
  if (!draftImage) return say("#bd-msg", "Sube una imagen para la insignia.", true);
  if (!body.name) return say("#bd-msg", "Escribe el nombre de la insignia.", true);
  if (!body.eventName) return say("#bd-msg", "Elige la instancia del evento.", true);
  const btn = e.currentTarget; btn.disabled = true; say("#bd-msg", "Creando…");
  const r = await L.badges(body);
  btn.disabled = false;
  if (!r.ok) return say("#bd-msg", r.error, true);
  draftImage = null; $("#bd-preview").hidden = true; $("#bd-pick span").textContent = "Subir imagen";
  $("#bd-name").value = ""; $("#bd-desc").value = ""; $("#bd-desc").oninput();
  say("#bd-msg", "Insignia creada. Usa OTORGAR para entregarla.");
  loadBadges();
};

async function loadBadges() {
  const r = await L.badges({ action: "list" });
  const box = $("#bd-list");
  if (!r.ok) { box.innerHTML = `<p class="smsg bad">${esc(r.error)}</p>`; return; }
  badgeList = r.badges;
  box.innerHTML = badgeList.length
    ? badgeList.map((x) => `<div class="vrow"><img class="badge-mini" data-badge="${x.id}" alt=""><span><b>${esc(x.name)}</b><small>${esc(badgeTitle(x))} · ${x.holders.length} ${x.holders.length === 1 ? "usuario" : "usuarios"}</small></span>
        <button type="button" class="ghost" data-award="${x.id}">Otorgar</button><button type="button" class="ghost del" data-drop="${x.id}">Borrar</button></div>`).join("")
    : '<p class="smsg">Todavía no hay insignias.</p>';
  paintBadgeImages(box);
}

$("#bd-list").onclick = async (e) => {
  const b = e.target.closest("button"); if (!b) return;
  const x = badgeList.find((y) => String(y.id) === (b.dataset.award || b.dataset.drop));
  if (!x) return;
  if (b.dataset.award) return awardBadge(x);
  const a = await ask({ title: "Borrar insignia", text: `¿Borrar "${x.name}"?`, detail: "Se le quita a todos los usuarios que la tienen.", focus: "cancel",
    buttons: [{ key: "del", label: "BORRAR", cls: "danger" }, { key: "cancel", label: "CANCELAR", cls: "neutral" }] });
  if (a !== "del") return;
  const r = await L.badges({ action: "delete", badgeId: x.id });
  if (!r.ok) return toast(r.error);
  loadBadges();
};

// Marcar o desmarcar usuarios: cada cambio se guarda al momento
async function awardBadge(x) {
  const r = await L.users({ action: "list" });
  if (!r.ok) return toast(r.error);
  const holders = new Set(x.holders);
  const d = openDialog(`<h3>Otorgar ${esc(x.name)}</h3><input id="aw-find" class="px-in" type="search" placeholder="Buscar usuario" aria-label="Buscar usuario">
    <div id="aw-list" class="aw-list">${r.users.filter((u) => u.active).map((u) => `<label class="checkrow" data-name="${esc(u.username.toLowerCase())}"><input type="checkbox" data-user="${u.id}"${holders.has(u.id) ? " checked" : ""}><span>${esc(u.username)}</span></label>`).join("")}</div>
    <p id="aw-msg" class="smsg"></p><div class="btns"><button class="play" data-k="close">Listo</button></div>`);
  d.onclick = (e) => { e.stopPropagation(); if (e.target.closest("button[data-k]")) closeDialog("cancel"); };
  dlgDone = () => loadBadges();
  $("#aw-find").oninput = () => { const q = $("#aw-find").value.trim().toLowerCase(); d.querySelectorAll("#aw-list label").forEach((l) => (l.hidden = !l.dataset.name.includes(q))); };
  d.querySelectorAll("[data-user]").forEach((c) => (c.onchange = async () => {
    c.disabled = true;
    const w = await L.badges({ action: c.checked ? "award" : "revoke", badgeId: x.id, userId: Number(c.dataset.user) });
    c.disabled = false;
    if (!w.ok) { c.checked = !c.checked; return say("#aw-msg", w.error, true); }
    say("#aw-msg", "Guardado");
  }));
  $("#aw-find").focus();
}
