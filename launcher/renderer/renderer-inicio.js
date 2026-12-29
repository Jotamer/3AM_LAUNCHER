// Navegación, fuente pixel, pantallas de acceso, inicio y arranque
// RUTEO DE NAVEGACION
$("#nav-home").onclick = () => goto("home");
$("#nav-inst").onclick = () => goto("instances");
$("#nav-changes").onclick = () => goto("changes");
$("#nav-opts").onclick = () => goto("settings");
$("#nav-profile").onclick = () => goto("profile");
$("#nav-mod").onclick = () => { if (me && me.role === "moderator") goto("mod"); };
$("#nav-support").onclick = () => goto(me && me.role === "moderator" ? "inbox" : "support");
document.addEventListener("click", (e) => { const b = e.target.closest("[data-goto]"); if (b) goto(b.dataset.goto); });

// FUENTE PIXEL (Incluye .nav-btn para filtrado correcto)
// Los nombres escritos por usuarios usan la fuente normal (clase nm, tarjetas y diálogos): conservan tildes y eñes
const PX_SEL = ".play,.ghost,.nav-btn,.px-h:not(.nm),.px-h2:not(.nm),.px-sq,.px-btn,.px-title,.feat-badge,.sbox-t,.itab,.vsel .vl";
const pxPlain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[¿¡]/g, "");
function pxFixEl(el) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) { const t = pxPlain(n.nodeValue); if (t !== n.nodeValue) n.nodeValue = t; }
}
function pxFix(root) { if (root.matches && root.matches(PX_SEL)) pxFixEl(root); if (root.querySelectorAll) root.querySelectorAll(PX_SEL).forEach(pxFixEl); }
new MutationObserver((ms) => {
  for (const m of ms) {
    if (m.type === "characterData") { const el = m.target.parentElement && m.target.parentElement.closest(PX_SEL); if (el) pxFixEl(el); }
    else m.addedNodes.forEach((n) => { if (n.nodeType === 1) pxFix(n); else if (n.nodeType === 3) { const el = n.parentElement && n.parentElement.closest(PX_SEL); if (el) pxFixEl(el); } });
  }
}).observe(document.body, { childList: true, characterData: true, subtree: true });
pxFix(document.body);
Icons.paint();

// PANTALLAS DE AUTENTICACION
const LG_SCREENS = ["login", "request", "restore"];
function lgShow(name) {
  LG_SCREENS.forEach((n) => ($("#lg-" + n).hidden = n !== name));
  for (const id of ["#login-err", "#rq-msg", "#rs-msg"]) { const el = $(id); el.textContent = ""; el.className = ""; }
  const first = { login: "#l-user", request: "#rq-user", restore: "#rs-user" }[name];
  if (first) $(first).focus();
}

$("#go-request").onclick = () => lgShow("request");
$("#go-restore").onclick = () => lgShow("restore");
document.querySelectorAll("#login [data-back]").forEach((b) => (b.onclick = () => lgShow("login")));

const MC_NAME = /^[A-Za-z0-9_]{3,16}$/, DISCORD_NAME = /^[\p{L}\p{N}_.#-]{2,37}$/u;
function lgSay(sel, text, ok) { const el = $(sel); el.textContent = text; el.className = ok ? "okmsg" : ""; }

async function lgRequest({ kind, msg, btn, user, discord, done }) {
  const username = user.value.trim();
  if (!MC_NAME.test(username)) return lgSay(msg, "Escribe tu nombre de usuario de Minecraft (3 a 16 caracteres: letras, números o _).");
  let d;
  if (discord) {
    d = discord.value.trim();
    if (!DISCORD_NAME.test(d)) return lgSay(msg, "Escribe tu nombre de usuario de Discord (2 a 37 caracteres, sin espacios).");
  }
  $(btn).disabled = true; lgSay(msg, "Enviando…", true);
  const r = await L.requestAccount({ kind, username, discord: d });
  if (!r.ok) { $(btn).disabled = false; return lgSay(msg, r.error || "No se pudo enviar la solicitud."); }
  user.value = ""; if (discord) discord.value = "";
  lgSay(msg, done, true);
  setTimeout(() => ($(btn).disabled = false), 4000);
}

$("#rq-form").onsubmit = (e) => {
  e.preventDefault();
  lgRequest({ kind: "create", msg: "#rq-msg", btn: "#rq-btn", user: $("#rq-user"), done: "Solicitud enviada. Un moderador la revisará y se pondrá en contacto contigo." });
};
$("#rs-form").onsubmit = (e) => {
  e.preventDefault();
  lgRequest({ kind: "restore", msg: "#rs-msg", btn: "#rs-btn", user: $("#rs-user"), discord: $("#rs-discord"), done: "Solicitud enviada. Un moderador te escribirá por Discord con tu contraseña temporal." });
};

// PANTALLA DE INICIO
let featuredCode = null, online = [], presTimer = null;

// E4: menos llamadas al servidor, sobre todo con la ventana minimizada o jugando
let lastRefresh = 0, lastPing = 0;
function startPolling() {
  clearInterval(poll);
  lastRefresh = Date.now(); lastPing = 0;
  const tick = () => {
    if (!me) return;
    const quiet = document.hidden || playingCode !== null && playingCode !== undefined, now = Date.now();
    if (now - lastPing >= (quiet ? 120 : 60) * 1000 - 1000) { lastPing = now; pingPresence(); }
    if (now - lastRefresh >= (quiet ? 300 : 120) * 1000 - 1000) { lastRefresh = now; refresh(); }
  };
  tick();
  poll = setInterval(tick, 15000);
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && me && Date.now() - lastRefresh > 30000) { lastRefresh = Date.now(); refresh(); }
});

async function pingPresence() {
  if (!me) return;
  const r = await L.presence();
  if (!me) return;
  if (!r.ok) { if (r.expired) toLogin("Tu sesión expiró. Inicia sesión de nuevo."); return; }
  online = r.users || []; online.forEach(wantAvatar);
  if ((r.replies || 0) > repliesUnread) toast("Un moderador respondió tu mensaje. Está en Soporte > Mis mensajes.");
  if ((r.replies || 0) !== repliesUnread) { repliesUnread = r.replies || 0; paintInbox(); }
  if (!$("#view-home").hidden) renderOnline();
}

function renderOnline() {
  const list = $("#online-list"), focused = list.contains(document.activeElement) ? document.activeElement.dataset.id : null, scroll = list.scrollTop;
  list.innerHTML = online.length
    ? online.map((u) => `<button type="button" class="orow" data-id="${u.id}" aria-label="Ver el perfil de ${esc(u.username)}">${pfpHtml(u, "s28")}<b>${esc(u.username)}</b><span class="meta"><small>${roleHtml(u.role)}</small><i>|</i><em>Online</em></span></button>`).join("")
    : '<p class="muted">Nadie está conectado.</p>';
  Theme.paintLogos(list);
  list.scrollTop = scroll;
  if (focused) list.querySelector(`[data-id="${focused}"]`)?.focus();
}

function renderHome() {
  const i = instances.find((x) => x.code === featuredCode) || null;
  const feat = $("#feat"), art = $("#feat-art");
  feat.disabled = !i; $("#home-log").disabled = !i;
  $("#feat-name").textContent = i ? i.name : "Aún no hay instancias";
  $("#online-feat").textContent = i ? i.name : "";
  const b = i ? badge(i) : "";
  $("#feat-badge").hidden = !b; $("#feat-badge").textContent = b.toUpperCase();
  const key = i && bannerKey(i), url = key && banners[key];
  art.innerHTML = url ? `<img class="cover" alt="" src="${url}">` : `<img class="ph" data-logo alt="" src="${Theme.logo}">`;
  if (i) loadBanner(i);
  renderOnline();
  renderHomeNews();
}

$("#online-list").onclick = (e) => { const r = e.target.closest(".orow"); if (r) openProfile(online.find((u) => String(u.id) === r.dataset.id)); };

$("#feat").onclick = () => {
  if (!featuredCode) return;
  openInstance(featuredCode);   
};

$("#home-log").onclick = () => { const i = instances.find((x) => x.code === featuredCode); if (i) openChangelog(i, latestPublic(i)); };

$("#home-gear").onclick = () => {
  if (!me || me.role !== "moderator") return;
  let pick = featuredCode;
  const isPublic = (i) => i.instance_versions.some((v) => v.channel === "stable");
  const rows = instances.map((i) => {
    const ok = isPublic(i);
    return `<button type="button" class="feat-opt${i.code === pick ? " on" : ""}" data-code="${i.code}"${ok ? "" : ' disabled aria-disabled="true"'}>
      <span><b>${esc(i.name)}</b><small>${ok ? `Versión ${esc(i.instance_versions.find((v) => v.channel === "stable").version)}` : "Sin versión pública (solo testing): no se puede destacar"}</small></span>
      ${i.code === featuredCode ? "<em>Actual</em>" : ""}</button>`;
  }).join("");
  const d = openDialog(`<p class="px-h2">MODPACK DESTACADO</p>
    <p class="muted">Elige la instancia que se muestra como principal en Inicio. Solo pueden destacarse instancias con una versión pública (no testing). Se mantiene hasta que un moderador la cambie.</p>
    <div class="feat-list">${rows || '<p class="muted">Aún no hay instancias subidas.</p>'}</div>
    <p id="ft-err" class="bad"></p>
    <div class="btns"><button class="play neutral" data-k="cancel">Cancelar</button><button id="ft-save" class="play" data-k="save" disabled>ESTABLECER MODPACK DESTACADO</button></div>`);
  d.classList.add("wide");
  
  d.onclick = async (e) => {
    if (!d.contains(e.target)) return;
      e.stopPropagation();
      const opt = e.target.closest(".feat-opt");
      if (opt && !opt.disabled) {
        pick = Number(opt.dataset.code);
        d.querySelectorAll(".feat-opt").forEach((o) => o.classList.toggle("on", o === opt));
        $("#ft-save").disabled = pick === featuredCode;
        return;
      }
      const k = e.target.closest("button[data-k]")?.dataset.k; if (!k) return;
      if (k === "cancel") return closeDialog("cancel");
      $("#ft-save").disabled = true; say("#ft-err", "");
      const r = await L.setFeatured({ code: pick });
      if (!r.ok) { $("#ft-save").disabled = false; return say("#ft-err", r.error, true); }
      closeDialog("saved"); toast("Modpack destacado actualizado.");
      await refresh();
    };
};

// Arranque: va al final, cuando ya están cargados todos los archivos de la interfaz
(async () => {
  L.appVersion().then((v) => { if (v) $("#app-ver").textContent = v; });
  const auth = L.autoLogin();   // se conecta mientras se preparan la fuente y el logo
  // Solo se carga 04B_19 ("Px") en la precarga de fuentes
  await Promise.all([document.fonts ? Promise.all([document.fonts.load("12px Px")]).catch(() => {}) : 0, document.fonts ? document.fonts.ready : 0, $("#splash img").decode().catch(() => {})]);
  splash.set(0.15);
  const r = await auth;
  splash.set(0.4);
  if (r.ok) await enter(r.me, splash);
  else { show("login"); renderSaved(r.saved); if (r.error) showRetry(r.error); }
  await splash.finish();
})();
