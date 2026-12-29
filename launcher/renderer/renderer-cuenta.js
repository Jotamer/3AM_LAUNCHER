// Carpeta de instancias, perfil, cuentas y temas
// CARPETA DE INSTANCIAS
let dirInfo = null;

async function renderInstalls() {
  const r = await L.instancesDir();
  if (!r.ok) return say("#gs-dir-msg", r.error || "No se pudo leer la carpeta.", true);
  dirInfo = r;
  $("#gs-dir").value = r.dir;
  $("#gs-dir-reset").disabled = r.isDefault;
  say("#gs-dir-msg", `${r.isDefault ? "Es la carpeta predeterminada del launcher." : "Es una carpeta personalizada."} ${r.existing ? `Hay ${r.existing} instancia${r.existing === 1 ? "" : "s"} en ella.` : "No hay instancias instaladas en ella."}`);
}

$("#gs-dir-open").onclick = async () => { const r = await L.openInstancesFolder(); if (!r.ok) say("#gs-dir-msg", r.error, true); };

$("#gs-dir-change").onclick = async () => {
  if (!dirInfo) await renderInstalls();
  const p = await L.pickInstancesDir();
  if (p.ok && !p.canceled) confirmDir(dirInfo, p.target);
};

$("#gs-dir-reset").onclick = () => { if (dirInfo && !dirInfo.isDefault) confirmDir(dirInfo, null); };

async function confirmDir(cur, target) {
  const dest = target || cur.defaultDir;
  let move = false;
  if (cur.existing) {
    const a = await ask({
      title: "Carpeta de instancias", text: `Se usará: ${dest}`,
      detail: `Tienes ${cur.existing} instancia${cur.existing === 1 ? "" : "s"} instalada${cur.existing === 1 ? "" : "s"}. ¿Qué hacemos con ${cur.existing === 1 ? "ella" : "ellas"}?`, stack: true, focus: "move",
      buttons: [
        { key: "move", label: "MOVER INSTANCIAS", desc: "Las lleva a la carpeta nueva con sus mods, mundos y configuración, y borra las de la carpeta anterior. Puede tardar varios minutos." },
        { key: "keep", label: "SOLO CAMBIAR LA CARPETA", desc: "Las instancias de la carpeta anterior no se tocan, pero el launcher dejará de verlas y tendrás que instalarlas de nuevo." },
        { key: "cancel", label: "CANCELAR", cls: "neutral", desc: "No cambia nada." },
      ],
    });
    if (a === "cancel") return;
    move = a === "move";
  }
  openDialog(`<h3>Carpeta de instancias</h3><p>${move ? "Moviendo las instancias, no cierres el launcher…" : "Guardando…"}</p><div class="bar indet"><i></i></div>`);
  dlgLocked = true;
  const w = await L.setInstancesDir({ target, move });
  dlgLocked = false;
  closeDialog("done");
  if (!w.ok) { say("#gs-dir-msg", w.error, true); return toast(w.error); }
  await refresh(); renderInstalls();
  const extra = w.skipped && w.skipped.length ? ` No se movieron las instancias ${w.skipped.join(", ")} porque ya existían en la carpeta nueva.` : "";
  toast(`Carpeta actualizada. ${move ? `Se movieron ${w.moved} instancia${w.moved === 1 ? "" : "s"}.` : ""}${extra}`);
}

// GESTION DE PERFIL
function renderProfile() {
  $("#ac-name").textContent = me.name;
  $("#ac-role").innerHTML = roleHtml(me.role);
  $("#pf-pfp").innerHTML = pfpHtml(me, "s80");
  $("#p-cur").value = ""; $("#p-new").value = ""; say("#p-msg", ""); say("#pf-msg", "");
  pfFile = null; 
  $("#pf-pick span").textContent = "Subir imagen";
  renderDiscord();
}

// VINCULAR CON DISCORD
async function renderDiscord() {
  const id = me.id;
  $("#dc-code").hidden = true; say("#dc-msg", "");
  for (const b of ["#dc-link", "#dc-check", "#dc-unlink"]) $(b).hidden = true;
  say("#dc-state", "Comprobando…");
  const r = await L.users({ action: "discordStatus" });
  if (!me || me.id !== id) return;   // se cambió de cuenta mientras respondía
  if (!r.ok) return say("#dc-state", "No se pudo comprobar la vinculación: " + r.error, true);
  say("#dc-state", r.linked ? `Vinculado con ${r.discord || "tu cuenta de Discord"}.` : "Vincula tu Discord para recuperar tu contraseña y usar los comandos del bot.");
  $("#dc-link").hidden = r.linked;
  $("#dc-unlink").hidden = !r.linked;
  return r.linked;
}

$("#dc-link").onclick = async () => {
  $("#dc-link").disabled = true;
  const r = await L.users({ action: "discordCode" });
  $("#dc-link").disabled = false;
  if (!r.ok) return say("#dc-msg", r.error, true);
  $("#dc-code").textContent = `/vincular codigo:${r.code}`; $("#dc-code").hidden = false;
  $("#dc-check").hidden = false;
  say("#dc-msg", `Escribe este comando en Discord antes de ${r.minutes} minutos.`);
};

$("#dc-check").onclick = async () => {
  const code = $("#dc-code").textContent;
  if (await renderDiscord()) return toast("Discord vinculado.");
  $("#dc-code").textContent = code; $("#dc-code").hidden = false; $("#dc-check").hidden = false;
  say("#dc-msg", "Todavía no está vinculado.");
};

$("#dc-unlink").onclick = async () => {
  const r = await L.users({ action: "discordUnlink" });
  if (!r.ok) return say("#dc-msg", r.error, true);
  renderDiscord();
};

async function changeAccount(user) {
  clearInterval(poll); snap = null; sel = null; edit = null; picked = {}; busy = false;
  await enter(user); toast(`Sesión de ${user.name} iniciada.`);
}

async function openSwitcher(note, isErr) {
  const r = await L.accounts();
  const rows = (r.accounts || []).map((a) => `<div class="accrow${a.id === r.currentId ? " on" : ""}">
      ${pfpHtml(a, "s28")}<span><b>${esc(a.name)}</b> <small class="muted">${roleHtml(a.role)}</small></span>
      ${a.id === r.currentId ? '<em>Activa</em>' : `<button class="play sm" data-k="sw" data-id="${a.id}">Cambiar</button><button class="ghost" data-k="rm" data-id="${a.id}">Quitar</button>`}</div>`).join("");
  const d = openDialog(`<h3>Cambiar de cuenta</h3>
    <p class="muted">Cuentas guardadas en este equipo. Cambia entre ellas sin volver a escribir la contraseña.</p>
    <div class="accs">${rows}</div>
    <p id="sw-err" class="${isErr ? "bad" : "muted"}">${esc(note || "")}</p>
    <div class="btns"><button class="play neutral" data-k="logout">Cerrar sesión</button><button class="play neutral" data-k="cancel">Cerrar</button><button class="play" data-k="add">Agregar otra cuenta</button></div>`);
  
  d.onclick = async (e) => {
    if (!d.contains(e.target)) return;
      e.stopPropagation();
      const b = e.target.closest("button[data-k]"); if (!b) return;
      const k = b.dataset.k, id = Number(b.dataset.id);
      if (k === "logout") { closeDialog("logout"); return toLogin(); }
      if (k === "cancel") return closeDialog("cancel");
      if (k === "add") return openAddAccount();
      if (k === "rm") { await L.removeAccount({ id }); return openSwitcher(); }
      b.disabled = true;
      const w = await L.switchAccount({ id });
      if (w.ok) { closeDialog("ok"); return changeAccount(w.me); }
      if (w.gone) return openAddAccount(w.username, w.error);
      openSwitcher(w.error, true);
    };
}

function openAddAccount(username, note) {
  const d = openDialog(`<h3>Agregar otra cuenta</h3>
    <p class="muted">Inicia sesión con la otra cuenta. Se quedará guardada en este equipo para cambiar de una a otra fácilmente.</p>
    <label class="sl" for="x-user">Usuario de Minecraft</label><input id="x-user" class="px-in" type="text" maxlength="16" autocomplete="username">
    <label class="sl" for="x-pass">Contraseña</label><input id="x-pass" class="px-in" type="password" autocomplete="current-password">
    <p id="x-err" class="smsg ${note ? "bad" : "muted"}">${esc(note || "")}</p>
    <div class="btns"><button class="play neutral" data-k="back">Volver</button><button class="play" data-k="go">Entrar</button></div>`);
  const u = $("#x-user"), p = $("#x-pass");
  u.value = username || "";
  const go = async () => {
    if (!u.value.trim() || !p.value) return say("#x-err", "Escribe el usuario y la contraseña.", true);
    $("#dialog button[data-k=go]").disabled = true;
    const r = await L.login({ username: u.value.trim(), password: p.value });
    if (r.ok) { closeDialog("ok"); return changeAccount(r.me); }
    $("#dialog button[data-k=go]").disabled = false; say("#x-err", r.error, true);
  };

  d.onclick = (e) => {
    if (!d.contains(e.target)) return;
      e.stopPropagation();
      const k = e.target.closest("button[data-k]")?.dataset.k;
      if (k === "back") openSwitcher();
      else if (k === "go") go();
    };
  
  d.onkeydown = (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT") go(); };
  (username ? p : u).focus();
}

$("#btn-switch").onclick = () => openSwitcher();
const rnd = () => {
  const a = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return [...crypto.getRandomValues(new Uint8Array(12))].map((x) => a[x % a.length]).join("");
};
$("#btn-gen").onclick = () => { $("#u-pass").value = rnd(); };

// MODERACION: subir instancias, cuentas e insignias en pestañas
let modTab = "upload";
function showModTab(k) {
  modTab = k;
  for (const b of $("#mod-tabs").children) {
    const on = b.dataset.mtab === k;
    b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1;
    $("#mp-" + b.dataset.mtab).hidden = !on;
  }
  $("#view-mod .page-body").scrollTop = 0;
}

async function openModPage() {
  if (!me || me.role !== "moderator") return goto("home");
  showModTab(modTab);
  say("#u-msg", ""); loadUsers(); renderBadgeAdmin(); fillUploadPick($("#f-pick").value);
  $("#gh-box").hidden = await L.hasToken();
  loadLoaders();
}

$("#mod-tabs").onclick = (e) => { const b = e.target.closest("[data-mtab]"); if (b) showModTab(b.dataset.mtab); };
$("#mod-tabs").onkeydown = (e) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const tabs = [...$("#mod-tabs").children], next = tabs[(tabs.findIndex((b) => b.dataset.mtab === modTab) + step + tabs.length) % tabs.length];
  showModTab(next.dataset.mtab); next.focus();
};

// ADMINISTRACION DE CUENTAS
async function loadUsers() {
  const r = await L.users({ action: "list" });
  if (!r.ok) return r.expired ? toLogin("Tu sesión expiró. Inicia sesión de nuevo.") : say("#u-msg", r.error, true);
  // Moderadores, beta testers y jugadores; dentro de cada rol, por nombre
  const rank = { moderator: 0, beta: 1 };
  r.users.sort((a, b) => (rank[a.role] ?? 2) - (rank[b.role] ?? 2) || a.username.localeCompare(b.username, "es", { sensitivity: "base" }));
  $("#u-list").innerHTML = r.users.map((u) => {
    const who = `data-id="${u.id}" data-n="${esc(u.username)}"`, mod = u.role === "moderator";
    return `<div class="urow"><p class="uhead"><b>${esc(u.username)}</b><small class="muted">${roleHtml(u.role)}${u.active ? "" : ", desactivada"}</small></p>
    <div class="uacts">
    ${mod ? "" : `<button class="ghost wide" data-a="reset" ${who}>Nueva contraseña</button>`}
    <button class="ghost${mod ? " wide" : ""}" data-a="active" data-id="${u.id}" data-v="${u.active}">${u.active ? "Desactivar" : "Activar"}</button>${mod ? "" : `<button class="ghost del" data-a="delete" ${who}>Eliminar</button>`}
    <button class="ghost wide" data-a="discord" ${who} data-v="${esc(u.discord || "")}" data-tip="${u.discord ? "Discord: " + esc(u.discord) : "Sin Discord registrado"}">Discord</button>
    </div>
    <label class="sl">Rol del usuario:</label>
    <span class="selwrap rs"><select class="rolesel px-in" data-id="${u.id}" data-r="${u.role}" aria-label="Rol de ${esc(u.username)}">${Object.entries(ROLES).map(([k, n]) => `<option value="${k}"${k === u.role ? " selected" : ""}>${n}</option>`).join("")}</select><i data-icon="chev"></i></span></div>`;
  }).join("");
  Icons.paint($("#u-list"));
}

$("#btn-create").onclick = async () => {
  const username = $("#u-name").value.trim(), password = $("#u-pass").value;
  if (!/^\w{3,16}$/.test(username)) return say("#u-msg", "Usuario inválido: 3 a 16 caracteres (letras, números o _).", true);
  if (password.length < 8) return say("#u-msg", "La contraseña debe tener al menos 8 caracteres.", true);
  const r = await L.users({ action: "create", username, password, role: $("#u-role").value });
  if (!r.ok) return say("#u-msg", r.error, true);
  say("#u-msg", `Cuenta creada. Usuario: ${username}. Contraseña: ${password}. Entrégasela en privado.`);
  $("#u-name").value = ""; $("#u-pass").value = ""; loadUsers();
};

$("#u-list").onchange = async (e) => {
  const sel = e.target.closest("select.rolesel"); if (!sel) return;
  const r = await L.users({ action: "setRole", id: Number(sel.dataset.id), role: sel.value });
  if (!r.ok) say("#u-msg", r.error, true);
  loadUsers();
};

$("#u-list").onclick = async (e) => {
  const b = e.target.closest("button"); if (!b) return;
  const id = Number(b.dataset.id); let r;
  if (b.dataset.a === "discord") {
    const discord = await askDiscord(b.dataset.n, b.dataset.v);
    if (discord === null) return;
    r = await L.users({ action: "setDiscord", id, discord });
    if (r.ok) say("#u-msg", `Discord de ${b.dataset.n} guardado.`);
  } else if (b.dataset.a === "reset") {
    const password = rnd();
    r = await L.users({ action: "reset", id, password });
    if (r.ok) say("#u-msg", `Nueva contraseña de ${b.dataset.n}: ${password}. Cópiala ahora y entrégasela en privado.`);
  } else if (b.dataset.a === "delete") {
    const c = await ask({
      title: "Eliminar cuenta", text: `¿Eliminar la cuenta de ${b.dataset.n}?`,
      detail: "Se borra por completo y no se puede deshacer. Esa persona ya no podrá entrar al launcher; si solo quieres bloquearla un tiempo, usa \"Desactivar\".",
      buttons: [{ key: "del", label: "ELIMINAR", cls: "danger" }, { key: "cancel", label: "CANCELAR", cls: "neutral" }], focus: "cancel",
    });
    if (c !== "del") return;
    r = await L.users({ action: "delete", id });
    if (r.ok) say("#u-msg", `Cuenta de ${b.dataset.n} eliminada.`);
  } else {
    r = await L.users({ action: "setActive", id, active: b.dataset.v !== "true" });
  }
  if (!r.ok) return say("#u-msg", r.error, true);
  loadUsers();
};

$("#btn-pass").onclick = async () => {
  const current = $("#p-cur").value, newPassword = $("#p-new").value;
  if (newPassword.length < 8) return say("#p-msg", "La nueva contraseña debe tener al menos 8 caracteres.", true);
  const r = await L.users({ action: "changePassword", current, newPassword });
  if (!r.ok) return say("#p-msg", r.error, true);
  $("#p-cur").value = ""; $("#p-new").value = ""; say("#p-msg", "Contraseña actualizada.");
};

// CONFIGURACION Y AJUSTES GLOBALES
let gs = null, gsRam = null;   

async function openSettingsPage() {
  openCustom();
  const [g] = await Promise.all([L.getGlobalSettings(), renderInstalls()]);
  if (g.ok) {
    gs = g;
    gsRam = gsRam || bindRam($("#gs-ram"), $("#gs-ram-n"), g.limits, (mb) => { const h = ramHint(mb, g.limits); $("#gs-ram-hint").className = "smsg" + (h.bad ? " bad" : ""); $("#gs-ram-hint").textContent = h.text; });
    $("#gs-jvm").value = g.settings.jvmArgs; gsRam.set(g.settings.ramMb);
    say("#gs-jvm-msg", "Valen para todas las instancias que no tengan los suyos (engranaje AJUSTES de cada instancia). Se aplican la próxima vez que abras el juego.");
    say("#gs-ram-msg", "");
  }
}

async function saveGlobal(which) {
  if (!gs) return;
  const body = { ramMb: gs.settings.ramMb, jvmArgs: gs.settings.jvmArgs };
  if (which === "jvm") body.jvmArgs = $("#gs-jvm").value; else body.ramMb = gsRam.get();
  const w = await L.setGlobalSettings(body), msg = which === "jvm" ? "#gs-jvm-msg" : "#gs-ram-msg";
  if (!w.ok) return say(msg, w.error, true);
  gs.settings = w.settings; $("#gs-jvm").value = w.settings.jvmArgs;
  say(msg, "Guardado. Se aplica la próxima vez que abras el juego.");
}

$("#gs-jvm-save").onclick = () => saveGlobal("jvm");
$("#gs-ram-save").onclick = () => saveGlobal("ram");
$("#gs-jvm-reset").onclick = () => { if (!gs) return; $("#gs-jvm").value = gs.defaults.jvmArgs; saveGlobal("jvm"); };
$("#gs-ram-reset").onclick = () => { if (!gs) return; gsRam.set(gs.defaults.ramMb); saveGlobal("ram"); };

// TEMAS VISUALES
const TH_LABELS = { bg: "Fondo", panel: "Paneles/Barra lateral", text: "Texto", line: "Líneas", accent: "Botones/Highlights", shadow: "Sombra de botones" };
let thDraft = null, thSel = "carmesi", previewing = false;    
const cloneJ = (o) => JSON.parse(JSON.stringify(o));
const savedTheme = () => THEMES.resolve(Theme.saved);

function revertPreview() {
  if (!previewing) return;
  previewing = false; Theme.apply(savedTheme());
}

function previewDraft() {
  previewing = true;
  Theme.apply({ id: "custom", name: "Personalizado", colors: thDraft.colors, logo: thDraft.logo });
  paintThemeUi(false);
}

function presetDraft(id) { const p = THEMES.PRESETS[id]; return { colors: cloneJ(p.colors), logo: p.logo }; }

function openCustom() {
  const sv = Theme.saved;
  thSel = sv.id; thDraft = sv.id === "custom" ? cloneJ(sv.custom) : presetDraft(sv.id);
  previewing = false; say("#th-msg", ""); paintThemeUi(true);
}

function paintThemeUi(full) {
  const T = THEMES;
  if (full) {
    $("#th-select").innerHTML = Object.entries(T.PRESETS).map(([id, p]) => `<option value="${id}">${esc(p.name)}</option>`).join("") + '<option value="custom">Tema personalizado</option>';
    $("#th-swatches").innerHTML = T.COLOR_KEYS.map((k) => `<label class="swatch"><input type="color" data-k="${k}"><span>${TH_LABELS[k]}</span><code></code></label>`).join("");
    $("#th-logos").innerHTML = Object.entries(T.LOGOS).map(([k, l]) => `<button type="button" class="logopick" data-k="${k}" data-tip="${esc(l.label)}" aria-label="Logo ${esc(l.label)}"><img src="${Theme.logoUrl(k)}" alt=""></button>`).join("");
  }
  $("#th-select").value = thSel;
  document.querySelectorAll("#th-swatches .swatch").forEach((l) => {
    const inp = l.querySelector("input"), v = thDraft.colors[inp.dataset.k];
    if (inp.value !== v) inp.value = v;
    l.querySelector("code").textContent = v;
  });
  document.querySelectorAll("#th-logos .logopick").forEach((b) => b.classList.toggle("on", b.dataset.k === thDraft.logo));
  $("#th-warn").textContent = Theme.warnings(thDraft.colors).join(" ");
}

async function saveTheme(saved) {
  const r = await L.setTheme(saved);
  if (!r.ok) return false;
  previewing = false; Theme.saved = r.theme; Theme.apply(savedTheme());
  return true;
}

$("#th-select").onchange = (e) => { thSel = e.target.value; thDraft = thSel === "custom" ? cloneJ(Theme.saved.custom) : presetDraft(thSel); previewDraft(); };
$("#th-swatches").oninput = (e) => {
  const k = e.target.dataset && e.target.dataset.k; if (!k) return;
  thDraft.colors[k] = e.target.value.toLowerCase(); thSel = "custom"; previewDraft();   
};
$("#th-logos").onclick = (e) => {
  const b = e.target.closest(".logopick"); if (!b) return;
  thDraft.logo = b.dataset.k; thSel = "custom"; previewDraft();
};
$("#th-save").onclick = async () => {
  const ok = await saveTheme(thSel === "custom" ? { id: "custom", custom: thDraft } : { id: thSel, custom: Theme.saved.custom });
  if (!ok) return say("#th-msg", "No se pudo guardar el tema.", true);
  say("#th-msg", "Tema guardado y aplicado.");
};
$("#th-reset").onclick = () => { thSel = "carmesi"; thDraft = presetDraft("carmesi"); previewDraft(); say("#th-msg", "Tema Carmesí cargado. Pulsa GUARDAR Y APLICAR para conservarlo."); };
