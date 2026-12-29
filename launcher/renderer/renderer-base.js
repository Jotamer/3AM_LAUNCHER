// Configuración, navegación y diálogos
// CONFIGURACION Y DEPENDENCIAS
const $ = (s) => document.querySelector(s);
Theme.paintLogos();   
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const VER = /^(testing )?\d+\.\d+\.\d+$/;
const VIEWS = ["home", "changes", "instances", "instance", "edit", "support", "inbox", "settings", "profile", "manage"];
const NAV_OF = { home: "#nav-home", changes: "#nav-changes", instances: "#nav-inst", instance: "#nav-inst", edit: "#nav-inst", support: "#nav-support", inbox: "#nav-support", settings: "#nav-opts", profile: "#nav-profile", manage: "#nav-profile" };
const ROLES = { moderator: "Moderador", beta: "Beta Tester", player: "Jugador" };
const roleName = (r) => (r === "service" ? "Servicio de Solicitudes" : ROLES[r] || ROLES.player);
// Nombre del rol con su insignia: se usa en todos los lugares donde aparece un rango
const roleHtml = (r) => `<span class="rol rol-${ROLES[r] ? r : "player"}">${r === "service" ? "" : Icons.svg("rol_" + (ROLES[r] ? r : "player"))}<span>${esc(roleName(r))}</span></span>`;
const NO_CHANGELOG = "Esta versión de la Instancia no contiene un registro de cambios, contacte a los administradores desde el menú de opciones para solicitar que lo suban a la brevedad";
const P_PLAY = { bar: "#bar", fill: "#fill", txt: "#bar-msg" };
const P_PUB = { bar: "#a-bar", fill: "#a-fill", txt: "#a-msg" };
const P_EDIT = { bar: "#a-bar-e", fill: "#a-fill-e", txt: "#e-msg" };

let busyCode = null;
let me = null, instances = [], installed = {}, sel = null, picked = {}, snap = null, busy = false, file = null, mdFile = null, poll = null;
let playingCode = null, edit = null, editFile = null, editMd = null, editBusy = false;
const banners = {};   

// INTERFAZ Y NAVEGACION
function show(id) { $("#login").hidden = id !== "login"; $("#app").hidden = id !== "app"; }
async function showView(v) {
  if (v !== "settings") revertPreview();

  const currentView = VIEWS.map((x) => $("#view-" + x)).find((el) => !el.hidden);
  const nextView = $("#view-" + v);

  if (currentView === nextView) return;

  if (currentView) {
    await currentView.animate(
      [
        { opacity: 1, transform: "scale(1)" },
        { opacity: 0, transform: "scale(0.98)" }
      ],
      { duration: 150, easing: "ease-in" }
    ).finished;

    currentView.hidden = true;
  }

  VIEWS.forEach((x) => {
    if (x !== v) $("#view-" + x).hidden = true;
  });
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("on", "#" + b.id === NAV_OF[v]));

  nextView.hidden = false;
  nextView.animate(
    [
      { opacity: 0, transform: "scale(1.01)" },
      { opacity: 1, transform: "scale(1)" }
    ],
    { duration: 200, easing: "ease-out" }
  );
}

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 6000);
}

function ping(title, body) { toast(`${title}. ${body}`); try { new Notification(title, { body }); } catch {} }
function say(sel, text, bad) { const el = $(sel); if (!el) return; el.classList.remove("bad", "muted"); el.classList.add(bad ? "bad" : "muted"); el.textContent = text; }

function progress(ids, { msg, pct }) {
  const bar = $(ids.bar), fl = $(ids.fill), txt = $(ids.txt);
  if (!bar) return;
  bar.hidden = false; bar.classList.toggle("indet", pct == null);
  fl.style.width = pct == null ? "" : Math.round(pct * 100) + "%";
  txt.className = "muted"; txt.textContent = msg + (pct == null ? "…" : ` ${Math.round(pct * 100)}%`);
}

const tip = $("#tip");
document.addEventListener("mousemove", (e) => {
  const t = e.target.closest && e.target.closest("[data-tip]");
  if (!t) { tip.hidden = true; return; }
  tip.textContent = t.dataset.tip; tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = Math.min(e.clientX + 16, innerWidth - w - 8) + "px";
  tip.style.top = Math.min(e.clientY + 18, innerHeight - h - 8) + "px";
});
document.addEventListener("mouseleave", () => (tip.hidden = true));
document.addEventListener("focusin", (e) => {
  const t = e.target.matches?.("[data-tip]:focus-visible") && e.target;
  if (!t) { tip.hidden = true; return; }
  tip.textContent = t.dataset.tip; tip.hidden = false;
  const r = t.getBoundingClientRect();
  tip.style.left = Math.max(8, Math.min(r.left, innerWidth - tip.offsetWidth - 8)) + "px";
  tip.style.top = Math.min(r.bottom + 6, innerHeight - tip.offsetHeight - 8) + "px";
});

// GESTION DE VENTANAS EMERGENTES (DIALOGOS CON CONTROL DE PROPAGACION)
let dlgDone = null, glogView = null, currentOverlayAnim = null;

let lastFocus = null;
function openDialog(html) {
  // Cancelar animaciones de cierre pendientes si se abre un subdiálogo
  if (currentOverlayAnim) {
    currentOverlayAnim.cancel();
    currentOverlayAnim = null;
  }
  
  const dPrev = dlgDone;
  dlgDone = null;
  if (dPrev) dPrev("cancel");

  const overlay = $("#overlay");
  const dialog = $("#dialog");

  // F9: el fondo no recibe foco mientras haya un diálogo; al cerrar vuelve a donde estaba
  if (overlay.hidden) lastFocus = document.activeElement;
  $("#app").inert = $("#login").inert = true;
  dialog.onclick = dialog.onkeydown = overlay.onclick = null;   // F8: nada heredado del diálogo anterior
  dialog.className = "";
  dialog.innerHTML = html;
  overlay.hidden = false;
  tip.hidden = true;

  dialog.animate(
    [
      { opacity: 0, transform: "translateY(8px) scale(0.97)" },
      { opacity: 1, transform: "translateY(0) scale(1)" }
    ],
    { duration: 180, easing: "ease-out" }
  );
  dialog.tabIndex = -1;
  dialog.focus();

  return dialog;
}

async function closeDialog(val) {
  const overlay = $("#overlay");

  if (currentOverlayAnim) {
    currentOverlayAnim.cancel();
    currentOverlayAnim = null;
  }

  if (!overlay.hidden) {
    currentOverlayAnim = overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120 });
    try {
      await currentOverlayAnim.finished;
    } catch (e) {
      // Si la animación fue cancelada por la apertura inmediata de otro diálogo
      return;
    }
    currentOverlayAnim = null;
  }

  overlay.hidden = true;
  $("#app").inert = $("#login").inert = false;
  if (lastFocus?.isConnected) lastFocus.focus();
  $("#dialog").innerHTML = "";
  $("#dialog").className = "";
  glogView = null;

  const d = dlgDone;
  dlgDone = null;
  if (d) d(val);
}
let dlgLocked = false;   // true mientras se repara: el diálogo no se puede cerrar
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#overlay").hidden && !dlgLocked) closeDialog("cancel"); });

function ask({ title, text, detail, buttons, stack, focus }) {
  const btn = (b) => `<button class="play ${b.cls || ""}" data-k="${b.key}">${esc(b.label)}</button>`;
  const body = stack
    ? buttons.map((b) => `<div class="opt">${btn(b)}${b.desc ? `<small>${esc(b.desc)}</small>` : ""}</div>`).join("")
    : `<div class="btns">${buttons.map(btn).join("")}</div>`;
  const d = openDialog(`<h3>${esc(title)}</h3><p>${esc(text)}</p>${detail ? `<p class="muted">${esc(detail)}</p>` : ""}${body}`);
  
  d.onclick = (e) => {
    if (!d.contains(e.target)) return;
      e.stopPropagation();
      const b = e.target.closest("button[data-k]");
      if (b) closeDialog(b.dataset.k);
    };

  const f = d.querySelector(`[data-k="${focus}"]`); if (f) f.focus();
  return new Promise((res) => (dlgDone = res));
}
