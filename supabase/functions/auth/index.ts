import { clientIp, db, sha256, hashPassword, json, signSession, verifyPassword } from "../_shared/common.ts";

// Login con usuario de Minecraft + contraseña. 5 fallos seguidos bloquean la cuenta 5 minutos.
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const { username, password } = await req.json().catch(() => ({}));
  if (typeof username !== "string" || typeof password !== "string" || !username || !password) {
    return json({ error: "Escribe tu usuario y tu contraseña" }, 400);
  }
  const bad = () => json({ error: "Usuario o contraseña incorrectos" }, 401);

  const { data: u } = await db.from("users").select("*").eq("username_lower", username.trim().toLowerCase()).maybeSingle();

  // Límites: por conexión, por conexión+cuenta (así nadie bloquea a otro) y por cuenta (ataques desde muchas conexiones)
  const ip = await sha256("login:" + clientIp(req));
  const pair = `par:${ip}:${username.trim().toLowerCase().slice(0, 16)}`;
  for (const [key, max, minutes] of [[`ip:${ip}`, 30, 5], [pair, 5, 5], ...(u ? [[`cuenta:${u.id}`, 50, 15]] : [])] as [string, number, number][]) {
    const { data: ok, error } = await db.rpc("login_allowed", { p_key: key, p_max: max, p_minutes: minutes });
    if (error) return json({ error: "No se pudo iniciar sesión. Inténtalo de nuevo." }, 500);
    if (!ok) return json({ error: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo." }, 429);
  }
  if (!u) { await hashPassword(password); return bad(); } // igualar tiempos de respuesta

  if (!(await verifyPassword(password, u.password_hash))) return bad();
  if (!u.active) return json({ error: "Tu cuenta está desactivada. Habla con el staff." }, 403);

  await db.from("users").update({ failed_attempts: 0, locked_until: null, last_login: new Date().toISOString() }).eq("id", u.id);
  await db.from("login_throttle").delete().eq("key", pair);
  return json({ mustChange: u.must_change_password, token: await signSession(u.id, u.token_version), id: u.id, name: u.username, role: u.role, avatar_v: u.avatar_v ?? null });
});
