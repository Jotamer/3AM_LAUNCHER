// Sesión
// SESION Y AUTENTICACION
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const splash = {
  el: $("#splash"), fill: $("#splash-fill"), t0: Date.now() - performance.now(), pct: 0,   // t0 = momento en que se abrió la página
  set(p) { this.pct = Math.max(this.pct, p); this.fill.style.width = Math.round(this.pct * 100) + "%"; },
  async finish() {
    this.set(1);
    await sleep(Math.max(300, 900 - (Date.now() - this.t0)));
    this.el.classList.add("out");
    await sleep(500); this.el.hidden = true;
  },
};

function toLogin(msg) {
  clearInterval(poll); clearInterval(presTimer); online = []; revertPreview(); me = null; snap = null; sel = null; busy = false; playingCode = null; edit = null; inboxUnread = 0; inboxSeen = null; closeDialog("cancel");
  L.logout().then(renderSaved);
  show("login"); lgShow("login");
  $("#login-err").textContent = msg || ""; $("#btn-login").disabled = false;
}

function renderSaved(r) {
  const list = (r && r.accounts) || [];
  $("#saved").hidden = !list.length;
  $("#saved-list").innerHTML = list.map((a) => `<button type="button" class="saved-row" data-id="${a.id}">${pfpHtml(a, "s28")}<b>${esc(a.name)}</b><i>•</i><small>${roleHtml(a.role)}</small></button>`).join("");
}

$("#saved-list").onclick = async (e) => {
  const b = e.target.closest("button[data-id]"); if (!b) return;
  b.disabled = true; $("#login-err").textContent = "";
  const r = await L.switchAccount({ id: Number(b.dataset.id) });
  if (r.ok) return enter(r.me);
  $("#login-err").textContent = r.error; renderSaved(await L.accounts());
  if (r.gone) $("#l-user").value = r.username;
};

$("#login-form").onsubmit = async (e) => {
  e.preventDefault();
  $("#btn-login").disabled = true; $("#login-err").textContent = "";
  const r = await L.login({ username: $("#l-user").value.trim(), password: $("#l-pass").value });
  $("#btn-login").disabled = false;
  if (r.ok) { $("#l-pass").value = ""; return enter(r.me); }
  $("#login-err").textContent = r.error;
};

// Falló la conexión al abrir: se ofrece volver a intentarlo sin cerrar el launcher
function showRetry(error) {
  const el = $("#login-err");
  el.innerHTML = `${esc(error)} <button type="button" class="px-link">Reintentar</button>`;
  el.querySelector("button").onclick = async () => {
    el.textContent = "Conectando…";
    const r = await L.autoLogin();
    if (r.ok) await enter(r.me); else { renderSaved(r.saved); if (r.error) showRetry(r.error); else el.textContent = ""; }
  };
}

async function enter(user, progress) {
  me = user;
  const mod = me.role === "moderator";
  $("#home-gear").hidden = !mod;
  $("#nav-mod").hidden = !mod;
  inboxUnread = 0; inboxSeen = null; paintInbox(); paintSidebarPfp(); wantAvatar(me);
  show("app"); showView("home"); renderHome();
  if (progress) progress.set(0.55);
  await refresh();
  if (progress) progress.set(0.8);
  await Promise.all(instances.filter((i) => installed[i.code]).map((i) => loadBanner(i).catch(() => {})));
  if (progress) progress.set(0.95);
  startPolling();
  // Sin "await": enter() no puede quedarse esperando porque la pantalla de carga taparía el diálogo
  if (user.mustChange) forcePassword().then((ok) => ok && showNews());
  else showNews();   
}
