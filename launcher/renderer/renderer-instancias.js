// Catálogo, detalle, consola, changelogs y ajustes de la instancia
// CATALOGO DE INSTANCIAS Y DETALLES
const latest = (i) => ofPreferred(i, i.instance_versions);
const installsOf = (i) => installed[i.code] || [];
const idOf = (x) => x.versionId ?? -1;
const instOf = (i, v) => installsOf(i).find((x) => idOf(x) === v.id);
const isOpt = (v) => v?.variant === "optimizada";
// El jugador que usa la variante optimizada recibe las actualizaciones de esa variante
const prefersOpt = (i) => { const x = inLatest(i) || installsOf(i)[0]; return !!x && isOpt(i.instance_versions.find((v) => v.id === x.versionId)); };
const ofPreferred = (i, list) => {
  const top = list.find((v) => !isOpt(v)) || list[0];
  return top && ((prefersOpt(i) && list.find((v) => isOpt(v) && v.number === top.number)) || top);
};
const newestPublic = (i) => ofPreferred(i, i.instance_versions.filter((v) => v.channel === "stable"));
// La última versión pública, en cualquiera de sus dos variantes, va a "latest"
const isNewestPublic = (i, v) => v.channel === "stable" && newestPublic(i)?.number === v.number;
const inLatest = (i) => installsOf(i).find((x) => x.folder === "latest");
// Versiones del catálogo + las guardadas en este equipo que ya no están en el servidor (sirven de respaldo)
const versionsOf = (i) => i.instance_versions.concat(installsOf(i)
  .filter((x) => !i.instance_versions.some((v) => v.id === x.versionId))
  .map((x) => ({ id: idOf(x), version: x.version, revision: x.revision, loader_version: x.loaderVersion, local: true })));
const verOf = (i, id) => versionsOf(i).find((x) => String(x.id) === String(id));
const defaultInstall = (i) => instOf(i, latest(i)) || inLatest(i) || installsOf(i)[0];
const lvOf = (i, t) => { const v = i.instance_versions.find((x) => x.id === t.versionId); return (v ? v.loader_version : t.loaderVersion) || i.loader_version; };

function isOutdated(i) {
  if (!installsOf(i).length) return false;
  const l = latest(i), mine = instOf(i, l);
  return !mine || (mine.revision || 0) < (l.revision || 0);
}

function installState(i, v) {
  if (offline) return { label: "Instalar instancia", on: false, tip: "Necesitas conexión para instalar o actualizar" };
  const mine = instOf(i, v);
  if (mine) {
    return (mine.revision || 0) < (v.revision || 0)
      ? { label: "Actualizar Instancia", on: true }
      : { label: "Instalar instancia", on: false, tip: "Ya tienes esta versión instalada" };
  }
  return { label: isNewestPublic(i, v) && inLatest(i) ? "Actualizar Instancia" : "Instalar instancia", on: true };
}

let offline = false, lastCatalog = "";
async function refresh() {
  const c = await L.catalog();
  if (!c.ok) return c.expired ? toLogin("Tu sesión expiró. Inicia sesión de nuevo.") : toast("No se pudo actualizar la lista: " + c.error);
  if (c.reconnected) { offline = false; return enter(c.reconnected); }
  if (c.offline && !offline) toast("Sin conexión: puedes jugar lo que ya está instalado.");
  offline = !!c.offline;
  instances = c.instances; installed = c.installed; playingCode = c.playing; featuredCode = c.featured ? c.featured.code : null;
  // Solo se redibuja el detalle si algo cambió, para no borrar mensajes ni cerrar el selector
  const snapshot = JSON.stringify([instances, installed, playingCode, offline]);
  const changed = snapshot !== lastCatalog; lastCatalog = snapshot;
  noticeTrash(c.trashed);
  noticeMissingDir(c.missingDir);
  notifyChanges(); renderCards(); checkInbox();
  if (!$("#view-home").hidden) renderHome();
  if (!$("#view-edit").hidden && edit && !instances.some((x) => x.code === edit.code)) { sel = null; edit = null; showView("instances"); renderCards(); }
  if (changed && sel && !busy && !$("#view-instance").hidden) renderDetail();
}

// Compara solo lo que hay en el servidor: cambiar de variante en este equipo no es una novedad
function notifyChanges() {
  const now = {};
  for (const i of instances) now[i.code] = new Map(i.instance_versions.map((v) => [v.id, v.revision || 0]));
  if (snap) for (const i of instances) {
    const before = snap[i.code];
    if (!before) { ping(`Nueva instancia: ${i.name}`, `Ya está disponible la versión ${latest(i).version}.`); continue; }
    const newest = i.instance_versions.filter((v) => v.number === i.instance_versions[0].number);
    const added = newest.find((v) => !before.has(v.id)), fixed = newest.find((v) => before.get(v.id) < (v.revision || 0));
    if (added) ping(`${i.name} se actualizó`, `Nueva versión ${added.version}.`);
    else if (fixed) ping(`${i.name} se actualizó`, `Se corrigió la versión ${fixed.version}.`);
  }
  snap = now;
}

function badge(i) {
  return !installed[i.code] ? "Nuevo" : isOutdated(i) ? "Actualizar" : "";
}

function renderCards() {
  const mod = me && me.role === "moderator", box = $("#cards");
  if (!instances.length) { box.innerHTML = '<p class="muted">Aún no hay instancias. Pide al staff que suba una.</p>'; return; }
  box.innerHTML = instances.map((i) => {
    const key = bannerKey(i), url = key && banners[key], b = badge(i);
    return `<div class="card" role="button" tabindex="0" data-code="${i.code}">
      <div class="card-art">${url ? `<img class="cover" alt="" src="${url}">` : `<img class="ph" data-logo alt="" src="${Theme.logo}">`}</div>
      ${b ? `<span class="feat-badge">${esc(b.toUpperCase())}</span>` : ""}
      ${mod ? `<button type="button" class="px-sq card-gear" data-gear="${i.code}" data-tip="Modificar instancia" aria-label="Modificar instancia"><i data-icon="gear"></i></button>` : ""}
      <div class="card-name"><span>${esc(i.name)}</span></div></div>`;
  }).join("");
  Icons.paint(box);
  instances.forEach((i) => loadBanner(i));
}

$("#cards").onclick = (e) => {
  const g = e.target.closest("[data-gear]");
  if (g) return openEdit(Number(g.dataset.gear));
  const c = e.target.closest(".card"); if (c) openInstance(Number(c.dataset.code));
};

$("#cards").onkeydown = (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("card")) { e.preventDefault(); openInstance(Number(e.target.dataset.code)); } };
$("#in-gear").onclick = () => { if (sel) openEdit(sel); };

function bannerKey(i) { const n = defaultInstall(i); return n ? `${i.code}:${n.versionId}:${n.revision || 0}` : null; }

function paintBanner(i) {
  const box = $("#banner-box"); if (!box) return;
  const key = bannerKey(i), url = key && banners[key];
  box.innerHTML = "";
  if (url) {
    const im = document.createElement("img"); im.className = "banner"; im.alt = "";
    im.onload = () => { if (im.naturalHeight) im.style.setProperty("--ar", im.naturalWidth / im.naturalHeight); };
    im.src = url; box.appendChild(im);
  }
  else { box.innerHTML = `<div class="banner ph"><img src="${Theme.logo}" data-logo alt=""></div>`; }
}

const bannerLoading = new Set();
async function loadBanner(i) {
  const key = bannerKey(i); if (!key || key in banners || bannerLoading.has(key)) return;
  bannerLoading.add(key);
  banners[key] = (await L.banner({ code: i.code, versionId: defaultInstall(i)?.versionId })) || "";
  bannerLoading.delete(key);
  if (sel === i.code && $("#banner-box")) paintBanner(i);
  if (sel === i.code && tab === "notas" && !$("#view-instance").hidden) renderDetail();
  if (featuredCode === i.code && !$("#view-home").hidden) renderHome();
  if (!$("#view-instances").hidden) renderCards();
}

// Las tres ventanas de una instancia. "Jugar" va primero: es la que se abre por defecto.
const TABS = [["jugar", "JUGAR"], ["admin", "ADMINISTRAR"], ["notas", "NOTAS DE CAMBIOS"]];
let tab = "jugar";

// Versión elegida (para jugar o instalar)
const chosen = (i) => verOf(i, picked[i.code]) || latest(i);
// Versión instalada sobre la que actúa "Administrar": la elegida si está en el equipo
const managed = (i) => instOf(i, chosen(i)) || defaultInstall(i);
const nameOf = (i, x) => verOf(i, idOf(x))?.version || x.version;
const off = (cond, tipText) => (cond ? ` aria-disabled="true"${tipText ? ` data-tip="${esc(tipText)}"` : ""}` : "");
const isOff = (el) => el.getAttribute("aria-disabled") === "true";

function renderDetail() {
  tip.hidden = true;
  const i = instances.find((x) => x.code === sel), box = $("#detail");
  if (!i) { box.innerHTML = ""; if (!$("#view-instance").hidden) goto("instances"); return; }
  $("#in-title").textContent = i.name; $("#in-gear").hidden = !(me && me.role === "moderator");

  // Redibujar no debe quitar el foco ni mover el desplazamiento
  const f = document.activeElement, focusId = box.contains(f) ? f.id : "";
  const caret = focusId && typeof f.selectionStart === "number" ? [f.selectionStart, f.selectionEnd] : null;
  const sameView = box.dataset.view === `${i.code}:${tab}`, scroll = sameView ? $("#tabpanel")?.scrollTop || 0 : 0;
  box.dataset.view = `${i.code}:${tab}`;

  box.innerHTML = `<div class="det">
    <div class="itabs" role="tablist" aria-label="Secciones de la instancia">${TABS.map(([k, label]) => `<button type="button" role="tab" id="tab-${k}" data-tab="${k}" class="itab${k === tab ? " on" : ""}" aria-selected="${k === tab}" aria-controls="tabpanel" tabindex="${k === tab ? 0 : -1}">${label}</button>`).join("")}</div>
    <div id="tabpanel" class="tabpanel tab-${tab}" role="tabpanel" aria-labelledby="tab-${tab}">${tab === "jugar" ? playHtml(i) : tab === "admin" ? adminHtml(i) : notesHtml(i)}</div>
    <div class="det-status"><div class="bar" id="bar" hidden><i id="fill"></i></div><p id="bar-msg" class="smsg"></p><button id="btn-cancel" class="ghost" hidden>Cancelar descarga</button></div></div>`;
  Icons.paint(box);
  if (busy) say("#bar-msg", playingCode === i.code ? "Minecraft se está abriendo." : "");
  $("#btn-cancel").onclick = () => L.cancelDownload();

  const bar = box.querySelector(".itabs");
  bar.onclick = (e) => { const t = e.target.closest("[data-tab]"); if (t) showTab(t.dataset.tab); };
  bar.onkeydown = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const k = TABS[(TABS.findIndex((t) => t[0] === tab) + step + TABS.length) % TABS.length][0];
    showTab(k); $("#tab-" + k).focus();
  };

  if (tab === "jugar") bindPlay(i);
  else if (tab === "admin") bindAdmin(i);
  else bindNotes(i);

  $("#tabpanel").scrollTop = scroll;
  if (focusId) { const el = document.getElementById(focusId); if (el) { el.focus(); if (caret && el.setSelectionRange) el.setSelectionRange(...caret); } }
}

function showTab(k) {
  if (k === tab) return;
  flushCfg();
  tab = k; renderDetail();
  if (k === "admin") { const i = instances.find((x) => x.code === sel); if (i) loadCfg(i.code); }
}

// ---- Pestaña JUGAR
function playHtml(i) {
  const v = chosen(i), st = installState(i, v), have = installsOf(i), dis = busy ? " disabled" : "";
  // Se juega la versión elegida; si es la última y no está, la anterior que haya (con aviso)
  const target = instOf(i, v) || (v.id === latest(i).id ? defaultInstall(i) : null);
  const playTip = have.length ? "Instala esta versión para poder jugarla" : "Esta instancia no está instalada";
  const size = v.local || !v.size ? "" : ` (${Math.round(v.size / 1048576)} MB)`;
  const action = st.label.startsWith("Actualizar") ? "Actualizar a" : "Instalar";
  const installTip = st.on ? `${action} la versión ${v.version}${size}` : st.tip;
  const address = i.server_address;
  const joinOff = !address || offline || !target;
  const joinTip = !address ? "No hay un servidor establecido para la instancia" : offline ? "Necesitas conexión para entrar al servidor" : !target ? playTip : `Abre Minecraft y entra a ${address}`;
  const live = playingCode === i.code;
  const update = !offline && !busy && isOutdated(i);
  return `<div id="banner-box" class="det-banner" data-code="${i.code}"></div>
    <div class="pgrid">
      <div class="pg-install">
        ${update ? `<button type="button" id="btn-update" class="updbox px-h2" data-tip="${esc(`Instalar la versión ${latest(i).version}`)}">ACTUALIZACION DISPONIBLE</button>` : ""}
        <button id="btn-install" class="play icon"${dis} aria-label="${esc(installTip)}" data-tip="${esc(installTip)}"${!busy && !st.on ? ' aria-disabled="true"' : ""}><i data-icon="download"></i></button>
      </div>
      <button id="btn-play" class="play pg-play"${dis}${!busy ? off(!target, playTip) : ""}>JUGAR INSTANCIA</button>
      <button id="btn-mclog" class="play neutral icon pg-log${live ? " live" : ""}" aria-label="Consola de Minecraft" data-tip="${live ? "Consola de Minecraft (en ejecución)" : "Consola de Minecraft (log del juego)"}"><i data-icon="terminal"></i></button>
      <button id="btn-join" class="play pg-join"${dis}${!busy && joinOff ? off(true, joinTip) : ` data-tip="${esc(joinTip)}"`}>ENTRAR A SERVIDOR</button>
      <label class="vsel pg-ver"><span class="vl">VERSION</span><select id="ver"${dis}>${versionsOf(i).map((x) => `<option value="${x.id}"${x.id === v.id ? " selected" : ""}>${esc(x.version)}${instOf(i, x) ? " ✓" : ""}</option>`).join("")}</select><i data-icon="chev"></i></label>
      <p id="srv" class="pg-srv" role="status"></p>
    </div>`;
}

function bindPlay(i) {
  const v = chosen(i);
  const target = instOf(i, v) || (v.id === latest(i).id ? defaultInstall(i) : null);
  paintBanner(i); loadBanner(i);
  paintServer(i); checkServer(i);
  $("#ver").onchange = (e) => { picked[i.code] = e.target.value; renderDetail(); };
  $("#btn-mclog").onclick = () => openGameLog(i);
  const playNow = (server) => async (e) => {
    if (isOff(e.currentTarget) || busy) return;
    if (idOf(target) !== v.id || (target.revision || 0) < (v.revision || 0)) {
      const r = await ask({
        title: "Aviso", text: "Aviso: Estás iniciando una versión desactualizada del modpack. ¿Deseas continuar?",
        buttons: [{ key: "go", label: "Continuar" }, { key: "cancel", label: "Cancelar", cls: "neutral" }], focus: "cancel",
      });
      if (r !== "go") return;
    }
    doPlay(i, target, server);
  };
  $("#btn-play").onclick = playNow();
  $("#btn-join").onclick = playNow(i.server_address);
  $("#btn-install").onclick = (e) => { if (!isOff(e.currentTarget) && !busy) doInstall(i, v); };
  // El aviso instala la última versión, aunque en la lista esté elegida otra
  if ($("#btn-update")) $("#btn-update").onclick = () => { if (busy) return; picked[i.code] = latest(i).id; renderDetail(); doInstall(i, latest(i)); };
}

// ---- Estado del servidor
const servers = {};   // { direccion: { online, players, max, at } }
function paintServer(i) {
  const el = $("#srv"); if (!el) return;
  const address = i.server_address, s = address && servers[address];
  el.classList.toggle("none", !address);
  el.removeAttribute("data-tip");
  if (!address) { el.textContent = "No hay un servidor establecido para la instancia"; return; }
  const state = offline ? "SIN CONEXION" : !s || s.online === undefined ? "CONSULTANDO…" : s.online ? "ENCENDIDO" : "APAGADO";
  el.innerHTML = `Estado del servidor: <b class="${state === "ENCENDIDO" ? "up" : state === "APAGADO" ? "down" : ""}">${state}</b>`;
  if (s?.online && !offline) el.dataset.tip = `${s.players} de ${s.max} jugadores conectados`;
}

async function checkServer(i) {
  const address = i.server_address;
  if (!address || offline) return;
  const s = (servers[address] = servers[address] || {});
  if (s.pending || Date.now() - (s.at || 0) < 25000) return;
  s.pending = true;
  const r = await L.ping({ address }).catch(() => ({ online: false }));
  Object.assign(s, { pending: false, at: Date.now(), online: !!r.online, players: r.players, max: r.max });
  const now = instances.find((x) => x.code === sel);
  if (now?.server_address === address) paintServer(now);
}
setInterval(() => {
  const i = instances.find((x) => x.code === sel);
  if (i && tab === "jugar" && !$("#view-instance").hidden && !document.hidden) checkServer(i);
}, 30000);

// ---- Pestaña ADMINISTRAR
const cfgs = {};      // ajustes de cada instancia, tal como se ven en pantalla
const unsaved = {};   // { codigo: { ramMb, jvmArgs } } todavía sin guardar
const sizes = {};     // { "codigo:carpeta": bytes }
let cfgTimer = null;

function adminHtml(i) {
  const c = cfgs[i.code], x = managed(i), have = installsOf(i);
  const wait = c ? "" : " disabled";
  const none = "Instala una versión primero";
  const cat = x && i.instance_versions.find((v) => v.id === x.versionId);
  const reTip = !x ? none : offline ? "Necesitas conexión para descargar el modpack" : !cat ? "Esta versión ya no está en el servidor" : "Vuelve a descargar esta versión del modpack. No cambia Minecraft ni el loader.";
  const check = (key, label) => `<label class="checkrow"><input type="checkbox" id="chk-${key}" data-flag="${key}"${c?.[key] ? " checked" : ""}${wait}><span>${label}</span></label>`;
  const act = (id, label, disabled, tipText, extra = "") => `<button type="button" id="${id}" class="play neutral full ${extra}"${disabled ? off(true, tipText) : tipText ? ` data-tip="${esc(tipText)}"` : ""}>${label}</button>`;
  const size = x && sizes[`${i.code}:${x.folder}`];
  return `<div class="adm">
    <section class="adm-col">
      <h3 class="px-h2">AJUSTES</h3>
      <label class="sl" for="c-jvm">JVM arguments</label>
      <textarea id="c-jvm" class="px-in area sm" spellcheck="false" placeholder="ejemplo: -XX:+UseG1GC"${wait}></textarea>
      <div class="cfg-row"><button type="button" id="g-jvm" class="play neutral sm"${wait}>USAR AJUSTES GLOBALES</button><span id="st-jvm" class="smsg" role="status"></span></div>
      <label class="sl" for="c-ram-n">Memoria RAM</label>
      <div class="ramrow"><input id="c-ram" class="px-range" type="range" aria-label="Memoria RAM"${wait}><input id="c-ram-n" class="px-in num" type="number"${wait}><span class="unit">MB</span></div>
      <p id="c-hint" class="smsg"></p>
      <div class="cfg-row"><button type="button" id="g-ram" class="play neutral sm"${wait}>USAR AJUSTES GLOBALES</button><span id="st-ram" class="smsg" role="status"></span></div>
      <div class="checks">
        ${check("maximize", "Iniciar Minecraft maximizado")}
        ${check("hideLauncher", "Ocultar launcher al iniciar Minecraft")}
        ${check("showLauncher", "Mostrar launcher al cerrar Minecraft")}
      </div>
      <div class="adm-folders">
        ${act("btn-folder", '<i data-icon="folder"></i><span>CARPETA DE INSTANCIA</span>', !x, x ? "Mods, logs y crash reports de la versión seleccionada" : none)}
        ${act("btn-data", '<i data-icon="folder"></i><span>DATOS PERSISTENTES</span>', false, "Mundos y opciones que se conservan entre versiones")}
      </div>
    </section>
    <section class="adm-col">
      <h3 class="px-h2">ADMINISTRAR VERSIONES INSTALADAS</h3>
      <label class="sl" for="inst-ver">Versiones instaladas</label>
      <label class="vsel"><span class="vl">VERSION</span><select id="inst-ver"${busy || !x ? " disabled" : ""}>${have.length ? have.map((y) => `<option value="${idOf(y)}" data-folder="${esc(y.folder)}"${y === x ? " selected" : ""}>${esc(nameOf(i, y))}</option>`).join("") : "<option>Ninguna</option>"}</select><i data-icon="chev"></i></label>
      <p class="smsg">${x ? `${have.length === 1 ? "1 versión instalada" : `${have.length} versiones instaladas`}${size ? ` · esta ocupa ${Math.round(size / 1048576)} MB` : ""}` : "Esta instancia no está instalada."}</p>
      ${act("btn-repair", "REPARAR INSTALACION", !x || busy, x ? "Revisa y repone archivos dañados" : none)}
      ${act("btn-reinstall", "REINSTALAR MODPACK", !x || !cat || offline || busy, reTip)}
      ${act("btn-remove", "BORRAR INSTALACION", !x || busy, x ? "" : none, "del")}
    </section></div>`;
}

function bindAdmin(i) {
  const x = managed(i), c = cfgs[i.code];
  if (!c) loadCfg(i.code); else bindCfg(i, c);
  if (x && !(`${i.code}:${x.folder}` in sizes)) loadSizes(i.code);
  $("#inst-ver").onchange = (e) => { picked[i.code] = e.target.value; renderDetail(); };
  const open = async (args, fail) => { const r = await L.openFolder({ code: i.code, ...args }); if (!r.ok) toast(fail || r.error); };
  $("#btn-folder").onclick = (e) => { if (!isOff(e.currentTarget)) open({ folder: x.folder }); };
  $("#btn-data").onclick = () => open({ folder: "persistent_data" }, "Aún no hay datos guardados: juega una vez.");
  $("#btn-repair").onclick = (e) => { if (!isOff(e.currentTarget) && !busy) openRepair(i, idOf(x)); };
  $("#btn-reinstall").onclick = (e) => { if (!isOff(e.currentTarget) && !busy) doReinstall(i, x); };
  $("#btn-remove").onclick = (e) => { if (!isOff(e.currentTarget) && !busy) removeInstalls(i, x); };
}

function bindCfg(i, c) {
  const code = i.code, jvm = $("#c-jvm");
  const hint = (mb) => { const h = ramHint(mb, c.limits); $("#c-hint").className = "smsg" + (h.bad ? " bad" : ""); $("#c-hint").textContent = h.text; };
  const ctl = bindRam($("#c-ram"), $("#c-ram-n"), c.limits, hint);
  ctl.set(c.ramMb);   // primero se pinta; después cada movimiento se guarda solo
  jvm.value = c.jvmArgs;
  const changed = (key, value) => { c[key] = value; (unsaved[code] = unsaved[code] || {})[key] = value; clearTimeout(cfgTimer); cfgTimer = setTimeout(flushCfg, 700); };
  const range = $("#c-ram"), num = $("#c-ram-n"), onRange = range.oninput, onNum = num.onchange;
  range.oninput = () => { onRange(); changed("ramMb", ctl.get()); };
  num.onchange = () => { onNum(); changed("ramMb", ctl.get()); };
  jvm.oninput = () => changed("jvmArgs", jvm.value);
  jvm.onchange = flushCfg;
  const useGlobal = async (key, label) => {
    if (unsaved[code]) delete unsaved[code][key];
    await flushCfg();
    const r = await L.setSettings({ code, reset: key });
    if (!r.ok) return say(label, r.error, true);
    c[key] = r.settings[key];
    if (key === "jvmArgs") $("#c-jvm") && ($("#c-jvm").value = c.jvmArgs);
    else if ($("#c-ram")) { ctl.set(c.ramMb); }
    say(label, "Usando los ajustes globales.");
  };
  $("#g-jvm").onclick = () => useGlobal("jvmArgs", "#st-jvm");
  $("#g-ram").onclick = () => useGlobal("ramMb", "#st-ram");
  document.querySelectorAll("[data-flag]").forEach((el) => {
    el.onchange = async () => {
      c[el.dataset.flag] = el.checked;
      const r = await L.setSettings({ code, [el.dataset.flag]: el.checked });
      if (!r.ok) toast(r.error || "No se pudo guardar el ajuste.");
    };
  });
}

async function loadCfg(code) {
  await flushCfg();
  const r = await L.getSettings({ code });
  if (!r.ok) return toast(r.error || "No se pudieron leer los ajustes.");
  const s = r.settings;
  const next = { ramMb: s.ramMb, jvmArgs: s.jvmArgs, maximize: s.maximize, hideLauncher: s.hideLauncher, showLauncher: s.showLauncher, limits: r.limits, ...unsaved[code] };
  const same = JSON.stringify(cfgs[code]) === JSON.stringify(next);
  cfgs[code] = next;
  if (!same && sel === code && tab === "admin") renderDetail();
}

// Guardado automático: se llama al dejar de escribir y antes de cambiar de pestaña o jugar
async function flushCfg() {
  clearTimeout(cfgTimer);
  for (const code of Object.keys(unsaved).map(Number)) {
    const changes = unsaved[code];
    delete unsaved[code];
    for (const [key, value] of Object.entries(changes)) {
      const label = key === "jvmArgs" ? "#st-jvm" : "#st-ram";
      const r = await L.setSettings({ code, [key]: value });
      if (sel === code) say(label, r.ok ? "Guardado" : r.error, !r.ok);
    }
  }
}

async function loadSizes(code) {
  const r = await L.installSizes({ code });
  if (!r.ok) return;
  for (const [folder, bytes] of Object.entries(r.sizes)) sizes[`${code}:${folder}`] = bytes;
  // Una carpeta que ya no está en disco no se vuelve a pedir en bucle
  for (const x of installed[code] || []) sizes[`${code}:${x.folder}`] ??= 0;
  if (sel === code && tab === "admin" && !$("#view-instance").hidden) renderDetail();
}
const forgetSizes = (code) => Object.keys(sizes).filter((k) => k.startsWith(code + ":")).forEach((k) => delete sizes[k]);

async function doReinstall(i, x) {
  const v = i.instance_versions.find((y) => y.id === x.versionId);
  const a = await ask({
    title: "Reinstalar modpack", text: `Se vuelve a descargar la versión ${v.version}. ¿Qué hacemos con los cambios que le hayas hecho?`,
    detail: "Tus mundos y opciones se conservan. Minecraft y el loader no se tocan.", stack: true, focus: "cancel",
    buttons: [
      { key: "mine", label: "CONSERVAR MIS CAMBIOS", desc: "Mantiene tu carpeta config y los mods que agregaste o desactivaste." },
      { key: "clean", label: "DEJARLA COMO EL MODPACK", cls: "neutral", desc: "Reemplaza config y mods por los originales." },
      { key: "cancel", label: "CANCELAR", cls: "neutral" },
    ],
  });
  if (a !== "mine" && a !== "clean") return;
  runInstall(i, v, { newest: isNewestPublic(i, v), keepMine: a === "mine", reinstall: true });
}

async function removeInstalls(i, x) {
  const have = installsOf(i), name = nameOf(i, x);
  const buttons = [{ key: "one", label: `BORRAR SOLO ${name.toUpperCase()}`, cls: "danger" }];
  if (have.length > 1) buttons.push({ key: "all", label: `BORRAR LAS ${have.length} VERSIONES`, cls: "danger" });
  buttons.push({ key: "cancel", label: "CANCELAR", cls: "neutral" });
  const a = await ask({
    title: "Borrar instalacion", text: have.length > 1 ? `¿Quieres borrar solo la versión ${name} o todas las versiones de ${i.name}?` : `¿Borrar la versión ${name} de ${i.name}? Es la única instalada.`,
    detail: "Se borran sus mods, capturas y configuración. Tus mundos y opciones se guardan en los datos persistentes.", stack: true, focus: "cancel", buttons,
  });
  if (a !== "one" && a !== "all") return;
  busy = true; busyCode = i.code; renderDetail();
  let error = "";
  for (const y of a === "all" ? have : [x]) {
    const r = await L.deleteInstall({ code: i.code, folder: y.folder });
    if (!r.ok) { error = r.error; break; }
  }
  busy = false;
  delete picked[i.code]; forgetSizes(i.code);
  Object.keys(banners).filter((k) => k.startsWith(i.code + ":")).forEach((k) => delete banners[k]);
  await refresh(); renderDetail();
  if (error) toast(error); else toast(a === "all" ? "Se borraron todas las versiones." : `Versión ${name} borrada.`);
}

// ---- Pestaña NOTAS DE CAMBIOS
const clDocs = {};   // { clave: texto | null }

// Una tarjeta por número de versión (las variantes "normal" y "optimizada" comparten el registro)
function noteVersions(i) {
  const numbers = [...new Set(i.instance_versions.map((v) => v.number ?? v.id))];
  return numbers.map((n) => {
    const group = i.instance_versions.filter((v) => (v.number ?? v.id) === n);
    const pref = ofPreferred(i, group);
    return pref.changelog_v ? pref : group.find((v) => v.changelog_v) || group.find((v) => instOf(i, v)) || null;
  }).filter(Boolean);
}
const noteKey = (i, v) => `${i.code}:${v.id}:${v.changelog_v || "local"}:${v.revision || 0}`;

function notesHtml(i) {
  const list = noteVersions(i).filter((v) => v.changelog_v || clDocs[noteKey(i, v)] !== null);
  const ready = list.filter((v) => v.changelog_v || clDocs[noteKey(i, v)]);
  if (!ready.length) return `<p class="cl-empty">${list.length ? "Cargando…" : "No hay changelogs subidos para este modpack."}</p>`;
  return `<div class="cl-list">${ready.map((v) => {
    const key = noteKey(i, v), mine = instOf(i, v), bkey = mine ? `${i.code}:${mine.versionId}:${mine.revision || 0}` : bannerKey(i), url = bkey && banners[bkey];
    const text = clDocs[key];
    return `<article class="cl-card">
      <div class="cl-art">${url ? `<img class="cover" alt="" src="${url}">` : `<img class="ph" data-logo alt="" src="${Theme.logo}">`}</div>
      <div class="cl-body">
        <h3 class="px-h2">CHANGELOG VERSION ${esc(v.version)}</h3>
        <p class="cl-prev">${text ? esc(text) : text === null ? "No se pudo cargar la vista previa." : "Cargando…"}</p>
        <button type="button" class="play sm" id="cl-${v.id}" data-cl="${v.id}">CHANGELOG COMPLETO</button>
      </div></article>`;
  }).join("")}</div>`;
}

// Primeras líneas del registro, sin los símbolos de Markdown
const preview = (md) => md.replace(/<!--[\s\S]*?-->/g, "").split("\n").filter((l) => !/^\s*#{1,6}\s/.test(l))
  .map((l) => l.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/, "").replace(/^\[[ xX]\]\s+/, "").replace(/[*_`~|]/g, "").trim())
  .filter((l) => l && !/^[-=:\s]+$/.test(l)).slice(0, 6).join("\n").slice(0, 320);

function bindNotes(i) {
  $("#tabpanel").onclick = (e) => {
    const b = e.target.closest("[data-cl]");
    if (b) openChangelog(i, verOf(i, b.dataset.cl));
  };
  loadNotes(i);
}

const notesLoading = new Set();
async function loadNotes(i) {
  if (notesLoading.has(i.code)) return;
  const todo = noteVersions(i).filter((v) => !(noteKey(i, v) in clDocs));
  if (!todo.length) return;
  notesLoading.add(i.code);
  for (const v of todo) {
    let text = null;
    if (v.changelog_v && !offline) {
      const r = await L.serverChangelog({ versionId: v.id });
      if (r.ok && r.text) text = preview(r.text);
    }
    const mine = instOf(i, v);
    if (!text && mine) {
      const r = await L.changelog({ code: i.code, versionId: mine.versionId });
      if (r.ok && r.state === "ok") text = preview(r.text) || null;
    }
    clDocs[noteKey(i, v)] = text;
    if (sel === i.code && tab === "notas") renderDetail();
  }
  notesLoading.delete(i.code);
}

async function doPlay(i, target, server) {
  busy = true; busyCode = i.code; renderDetail();
  await flushCfg();   // los ajustes recién escritos valen para esta partida
  const meta = { mc_version: i.mc_version, loader: i.loader, loader_version: lvOf(i, target) };
  const r = await L.play({ code: i.code, versionId: target.versionId, name: i.name, meta, server });
  if (!r.ok) {
    busy = false;
    if (r.expired) return toLogin("Tu sesión expiró. Inicia sesión de nuevo.");
    renderDetail(); say("#bar-msg", r.error, true);
    if (r.repairable) offerRepair(i, target.versionId);
    return;
  }
  playingCode = i.code;
  $("#bar").hidden = true; $("#bar-msg").textContent = "Minecraft se está abriendo."; refresh();
}

async function doInstall(i, v) {
  const newest = isNewestPublic(i, v), old = inLatest(i);
  let previous;
  if (newest && old && !instOf(i, v)) {
    const a = await ask({
      title: "Actualizar", text: `Tienes la versión ${old.version} instalada. ¿Qué hacemos con ella?`, stack: true, focus: "keep",
      buttons: [
        { key: "keep", label: "CONSERVAR Y ACTUALIZAR", desc: `La ${old.version} queda guardada y podrás volver a jugarla desde el selector de versión. La ${v.version} recibe una copia de tus mundos y opciones.` },
        { key: "delete", label: "ELIMINAR Y ACTUALIZAR", cls: "danger", desc: `Borra de tu equipo la ${old.version} con sus capturas y configuración de mods. Tus mundos y opciones pasan a la ${v.version}.` },
        { key: "cancel", label: "CANCELAR", cls: "neutral" },
      ],
    });
    if (a !== "keep" && a !== "delete") return;
    previous = a;
  }
  // Corrección de una versión ya instalada: el jugador decide qué pasa con sus cambios
  let keepMine = false;
  if (instOf(i, v)) {
    const a = await ask({
      title: "Actualizar", text: "Esta versión tiene una corrección. ¿Qué hacemos con los cambios que le hayas hecho?", stack: true, focus: "mine",
      buttons: [
        { key: "mine", label: "CONSERVAR MIS CAMBIOS", desc: "Mantiene tu carpeta config y los mods que agregaste o desactivaste. Algún ajuste nuevo del modpack podría no aplicarse." },
        { key: "clean", label: "DEJARLA COMO EL MODPACK", cls: "neutral", desc: "Reemplaza config y mods por los de la corrección. Tus mundos y opciones se conservan." },
        { key: "cancel", label: "CANCELAR", cls: "neutral" },
      ],
    });
    if (a !== "mine" && a !== "clean") return;
    keepMine = a === "mine";
  }
  runInstall(i, v, { newest, previous, keepMine });
}

async function runInstall(i, v, { newest, previous, keepMine, reinstall }) {
  busy = true; busyCode = i.code; renderDetail();
  const r = await L.install({ code: i.code, name: i.name, versionId: v.id, version: v.version, revision: v.revision || 0, newest, previous, keepMine, reinstall, meta: { mc_version: i.mc_version, loader: i.loader, loader_version: v.loader_version || i.loader_version } });
  busy = false;
  if (!r.ok) {
    if (r.expired) return toLogin("Tu sesión expiró. Inicia sesión de nuevo.");
    renderDetail(); say("#bar-msg", r.cancelled ? "Descarga cancelada. Si vuelves a instalar, continúa donde quedó." : r.error, !r.cancelled); return;
  }
  picked[i.code] = v.id;
  Object.keys(banners).filter((k) => k.startsWith(i.code + ":")).forEach((k) => delete banners[k]);
  forgetSizes(i.code);
  await refresh(); renderDetail();
  say("#bar-msg", r.warning || `Versión ${v.version} ${reinstall ? "reinstalada" : "instalada"}.`, !!r.warning);
}

L.onStatus(async (s) => {
  if (s.done) {
    busy = false; playingCode = null; renderDetail(); refresh();
    const i = s.repair && instances.find((x) => x.code === s.repair.code);
    if (i) offerRepair(i, s.repair.versionId);
    else {
      if (s.data) await afterSession(s.data);
      const c = s.crash && instances.find((x) => x.code === s.crash.code);
      if (c) offerCrash(c, s.crash.file);
    }
    return;
  }
  // F7: si se está viendo otra instancia, el progreso dice de cuál es
  const other = sel !== busyCode && instances.find((x) => x.code === busyCode);
  progress(P_PLAY, other && s.msg ? { ...s, msg: `${other.name}: ${s.msg}` } : s);
  if ($("#btn-cancel")) $("#btn-cancel").hidden = !s.cancel;
});

// FUNCIONES DE CONSOLA
const GLOG_STATE = { live: "en ejecución", last: "última sesión", file: "logs/latest.log", ended: "sesión terminada" };
const logLine = (l) => {
  const s = l.s, c = l.k === "l" ? "ln-l" : /\b(ERROR|FATAL)\b|Exception|Caused by:|^\s+at\s/.test(s) ? "ln-e" : /\bWARN\b/.test(s) ? "ln-w" : "";
  return `<div${c ? ` class="${c}"` : ""}>${esc(s) || "&nbsp;"}</div>`;
};

function appendGameLog(lines) {
  const el = glogView.el, atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 40;   
  el.insertAdjacentHTML("beforeend", lines.map(logLine).join(""));
  for (let n = el.childElementCount - 5000; n > 0; n--) el.firstElementChild.remove();
  if (atEnd) el.scrollTop = el.scrollHeight;
}

async function openGameLog(i) {
  const r = await L.gameLog({ code: i.code, versionId: picked[i.code] || latest(i).id });
  if (!r.ok) return toast(r.error || "No se pudo leer la consola.");
  if (r.state === "none") {
    const d = openDialog(`<h3>Consola de Minecraft</h3><p>Esta instancia todavía no se ha abierto. Cuando la inicies, aquí verás lo que escribe el juego, en vivo.</p><div class="btns"><button class="play" data-k="close">Cerrar</button></div>`);
    d.onclick = (e) => { if (e.target.closest("button[data-k]")) closeDialog("cancel"); };
    return;
  }
  const d = openDialog(`<h3>Consola de ${esc(i.name)} <small class="muted" id="gl-state">${GLOG_STATE[r.state]}</small></h3>
    <div id="gl" class="mclog" tabindex="0"></div>
    <div class="btns"><button class="play neutral" data-k="copy">Copiar todo</button><button class="play" data-k="close">Cerrar</button></div>`);
  d.classList.add("wide");
  const el = $("#gl"); glogView = { code: i.code, have: r.next, el };
  el.innerHTML = r.lines.map(logLine).join(""); el.scrollTop = el.scrollHeight;
  d.onclick = async (e) => {
    const k = e.target.closest("button[data-k]")?.dataset.k;
    if (k === "close") return closeDialog("cancel");
    if (k === "copy") {
      try { await navigator.clipboard.writeText([...el.children].map((c) => c.textContent.replace(/\u00a0/g, " ")).join("\n")); toast("Consola copiada."); }
      catch { toast("No se pudo copiar."); }
    }
  };
}
L.onGameLog((m) => {
  if (!glogView || glogView.code !== m.code) return;
  const skip = Math.max(0, glogView.have - m.from), add = m.lines.slice(skip);   
  if (add.length) appendGameLog(add);
  glogView.have = Math.max(glogView.have, m.from + m.lines.length);
  if (m.ended && $("#gl-state")) $("#gl-state").textContent = GLOG_STATE.ended;
});

// VISUALIZADOR DE REGISTRO DE CAMBIOS
const clCache = {};   
const latestPublic = (i) => i.instance_versions.filter((v) => v.channel === "stable")[0] || latest(i);

async function openChangelog(i, v) {
  v = v || verOf(i, picked[i.code]) || latest(i);
  // La variante optimizada sin registro propio muestra el de la versión común
  if (!v.changelog_v) v = i.instance_versions.find((x) => x.number === v.number && x.changelog_v) || v;
  let doc = null;
  if (v.changelog_v) {
    const key = `${v.id}:${v.changelog_v}`;
    if (!clCache[key]) {
      const r = await L.serverChangelog({ versionId: v.id });
      if (!r.ok) return r.expired ? toLogin("Tu sesión expiró. Inicia sesión de nuevo.") : toast(r.error || "No se pudo leer el registro de cambios.");
      if (r.text) clCache[key] = { text: r.text, truncated: !!r.truncated };
    }
    doc = clCache[key] || null;
  }
  const mine = instOf(i, v);
  if (!doc && mine) {
    const r = await L.changelog({ code: i.code, versionId: mine.versionId });
    if (r.ok && r.state === "ok") doc = { text: r.text, truncated: !!r.truncated };
  }
  const body = doc
    ? `<div class="md">${Markdown.render(doc.text)}</div>${doc.truncated ? '<p class="muted">El registro es muy largo: se muestra solo el principio.</p>' : ""}`
    : `<p>${esc(NO_CHANGELOG)}</p>`;
  const d = openDialog(`<h3>Cambios de ${esc(i.name)} (${esc(v.version)})</h3>${body}<div class="btns"><button class="play" data-k="close">Cerrar</button></div>`);
  d.classList.add("wide");
  d.onclick = (e) => {
    const a = e.target.closest("a[data-href]");
    if (a) { e.preventDefault(); return L.openUrl(a.dataset.href); }
    if (e.target.closest("button[data-k]")) closeDialog("cancel");
  };
  d.querySelector("button[data-k]").focus();
}

// GESTION DE AJUSTES GLOBALES
const gbText = (mb) => `${+(mb / 1024).toFixed(2)} GB`;

function bindRam(range, num, limits, onChange) {
  const step = 256, maxMb = Math.max(limits.minMb, Math.floor(limits.maxMb / step) * step);
  range.min = num.min = limits.minMb; range.max = num.max = maxMb; range.step = num.step = step;
  const clamp = (v) => Math.min(Math.max(Math.round((Number(v) || limits.minMb) / step) * step, limits.minMb), maxMb);
  const paint = () => range.style.setProperty("--pct", (((range.value - range.min) / (range.max - range.min || 1)) * 100) + "%");
  const set = (v) => { range.value = num.value = clamp(v); paint(); if (onChange) onChange(Number(range.value)); };
  range.oninput = () => set(range.value);
  num.onchange = () => set(num.value);
  return { set, get: () => Number(range.value) };
}

const ramHint = (mb, limits) => ({
  bad: mb > limits.maxMb * 0.75,
  text: `Tu equipo tiene ${gbText(limits.maxMb)} de RAM. ` + (mb > limits.maxMb * 0.75 ? "Asignar tanta memoria puede dejar lento el sistema; deja al menos 2 GB libres." : "Deja al menos 2 GB libres para el sistema."),
});

function goto(view) {
  showView(view);
  if (view === "home") renderHome();
  else if (view === "changes") renderChanges();
  else if (view === "instances") renderCards();
  else if (view === "settings") openSettingsPage();
  else if (view === "profile") renderProfile();
  else if (view === "mod") openModPage();
  else if (view === "support") openSupportPage();
  else if (view === "inbox") loadInbox();
}

function openInstance(code) {
  flushCfg();
  sel = code; tab = "jugar"; delete cfgs[code]; forgetSizes(code);
  Object.keys(clDocs).filter((k) => clDocs[k] === null).forEach((k) => delete clDocs[k]);   // se reintenta
  showView("instance"); renderDetail();
}
window.addEventListener("beforeunload", () => { flushCfg(); });
