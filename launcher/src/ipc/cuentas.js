// Sesión, cuentas guardadas y administración de usuarios
const { ipcMain } = require("electron");
const store = require("../store");
const api = require("../api");
const { S, fail } = require("./estado");

// ---- Cuentas guardadas en este equipo
// Cada cuenta guarda su token de sesión, todo cifrado con DPAPI (safeStorage). El renderer nunca ve los tokens.
const readAcc = () => {
  try { const a = JSON.parse(store.loadSecret("accounts") || "null"); if (a && Array.isArray(a.list)) return a; } catch {}
  return { list: [], current: null };
};
const writeAcc = (a) => store.saveSecret("accounts", JSON.stringify(a));
const pubAcc = (a) => ({ accounts: a.list.map(({ id, name, role, avatar }) => ({ id, name, role, avatar })), currentId: a.current });
function rememberAccount(user, token) {
  const a = readAcc();
  const i = a.list.findIndex((x) => x.id === user.id);
  const entry = { id: user.id, name: user.name, role: user.role, token, at: Date.now(), avatar: i >= 0 ? a.list[i].avatar : undefined };   // la foto guardada se conserva
  if (i >= 0) a.list[i] = entry; else a.list.push(entry);
  a.current = user.id;
  writeAcc(a);
  guardGithubToken(user);
}
// D5: el token de GitHub se borra de este equipo cuando su dueño deja de ser moderador
function guardGithubToken(user) {
  const s = store.readJson("launcher.json", {});
  if (!store.loadSecret("gh-token")) return;
  if (s.tokenOwner === user.id && user.role !== "moderator") { store.deleteSecret("gh-token"); delete s.tokenOwner; }
  else if (!s.tokenOwner && user.role === "moderator") s.tokenOwner = user.id;
  else return;
  store.writeJson("launcher.json", s);
}
function forgetAccount(id) {
  const a = readAcc();
  a.list = a.list.filter((x) => x.id !== id);
  if (a.current === id) a.current = null;
  writeAcc(a);
}
const busyMsg = () => S.playing ? "Cierra Minecraft antes de cambiar de cuenta." : S.installing ? "Espera a que termine la instalación antes de cambiar de cuenta." : null;

ipcMain.handle("auth:auto", async () => {
  const a = readAcc();
  let acc = a.list.find((x) => x.id === a.current);
  let legacy = false;                                   // sesión guardada por versiones anteriores del launcher
  if (!acc) { const t = store.loadSecret("session"); if (t) { acc = { token: t }; legacy = true; } }
  if (!acc) return { ok: false, saved: pubAcc(a) };
  api.setSession(acc.token);
  try {
    S.me = await api.call("users", { method: "POST", body: { action: "me" } });
    rememberAccount(S.me, acc.token);                     // también actualiza el rol si cambió
    if (legacy) store.deleteSecret("session");
    return { ok: true, me: S.me };
  } catch (e) {
    if (e.status === 401) {
      api.setSession(null);
      if (legacy) store.deleteSecret("session"); else forgetAccount(acc.id);
      return { ok: false, saved: pubAcc(readAcc()) };
    }
    // Sin conexión: con una cuenta validada hace poco se puede jugar lo que ya está instalado
    if ((!e.status || e.status >= 500) && acc.at && Date.now() - acc.at < OFFLINE_DAYS * 86400000) {
      S.me = { id: acc.id, name: acc.name, role: "user", offline: true };
      return { ok: true, me: S.me };
    }
    return { ok: false, error: "No se pudo conectar con el servidor: " + e.message, saved: pubAcc(a) };
  }
});

const OFFLINE_DAYS = 7;

// Al volver la conexión se comprueba la cuenta y se sale del modo sin conexión
async function reconnect() {
  const user = await api.call("users", { method: "POST", body: { action: "me" } });
  const token = readAcc().list.find((x) => x.id === user.id)?.token;
  S.me = user;
  if (token) rememberAccount(user, token);
}

ipcMain.handle("auth:login", async (_e, { username, password }) => {
  if (S.me && busyMsg()) return { ok: false, error: busyMsg() };
  const prev = S.me, prevToken = readAcc().list.find((x) => x.id === readAcc().current)?.token;
  try {
    const r = await api.call("auth", { method: "POST", body: { username, password } });
    api.setSession(r.token);
    S.me = { id: r.id, name: r.name, role: r.role, mustChange: r.mustChange };
    rememberAccount(S.me, r.token);
    store.deleteSecret("session");
    return { ok: true, me: S.me };
  } catch (e) {
    S.me = prev; api.setSession(prevToken || null);       // si falla agregar otra cuenta, se conserva la actual
    return fail(e);
  }
});

// Al salir (cerrar sesión, cambiar de cuenta, cerrar el launcher) se avisa para desaparecer de "Usuarios conectados" al instante
const leavePresence = () => (S.me
  ? Promise.race([api.call("presence", { method: "POST", body: { action: "leave" } }).catch(() => {}), new Promise((r) => setTimeout(r, 1500))])
  : Promise.resolve());

ipcMain.handle("auth:logout", async () => {
  await leavePresence();
  if (S.me) forgetAccount(S.me.id);
  store.deleteSecret("session");
  S.me = null; api.setSession(null);
  return pubAcc(readAcc());
});

ipcMain.handle("accounts:list", () => ({ ok: true, ...pubAcc(readAcc()) }));

ipcMain.handle("accounts:switch", async (_e, { id }) => {
  if (S.me && busyMsg()) return { ok: false, error: busyMsg() };
  const a = readAcc(), acc = a.list.find((x) => x.id === id);
  if (!acc) return { ok: false, error: "Esa cuenta ya no está guardada en este equipo." };
  const prevToken = a.list.find((x) => x.id === a.current)?.token || null;
  await leavePresence();                                 // la cuenta anterior deja de verse como conectada
  api.setSession(acc.token);
  try {
    const u = await api.call("users", { method: "POST", body: { action: "me" } });
    S.me = u; rememberAccount(u, acc.token);
    return { ok: true, me: S.me };
  } catch (e) {
    api.setSession(prevToken);                          // la cuenta actual sigue activa
    if (e.status === 401) {
      forgetAccount(id);
      return { ok: false, gone: true, username: acc.name, error: `La sesión de ${acc.name} expiró. Agrégala de nuevo con su contraseña.` };
    }
    return { ok: false, error: "No se pudo cambiar de cuenta: " + e.message };
  }
});

ipcMain.handle("accounts:remove", (_e, { id }) => {
  if (S.me && S.me.id === id) return { ok: false, error: "Para salir de la cuenta activa usa \"Cerrar sesión\"." };
  forgetAccount(id);
  return { ok: true, ...pubAcc(readAcc()) };
});

ipcMain.handle("users", async (_e, body) => {
  try {
    const { token, ...res } = await api.call("users", { method: "POST", body });
    // Al cambiar la contraseña llega una sesión nueva: se guarda aquí y no sale al renderer
    if (token && S.me) { api.setSession(token); S.me.mustChange = false; rememberAccount(S.me, token); }
    return { ok: true, ...res };
  } catch (e) { return fail(e); }
});

Object.assign(module.exports, { readAcc, writeAcc, reconnect, leavePresence });
