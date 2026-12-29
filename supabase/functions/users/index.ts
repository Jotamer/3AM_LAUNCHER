import { audit, db, hashPassword, json, requireUser, signSession, verifyPassword } from "../_shared/common.ts";
import { randomText } from "../_shared/discord.ts";

const NAME = /^[A-Za-z0-9_]{3,16}$/;
const okPass = (p: unknown) => typeof p === "string" && p.length >= 8 && p.length <= 72;

// Acciones para cualquier usuario: me, changePassword, discordStatus, discordCode, discordUnlink.
// Acciones solo de moderadores: list, create, reset, setRole, setActive, delete.
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const u = await requireUser(req);
  if (u instanceof Response) return u;
  const b = await req.json().catch(() => ({}));

  if (b.action === "me") {
    const { data: m } = await db.from("users").select("must_change_password").eq("id", u.id).single();
    return json({ mustChange: !!m?.must_change_password, id: u.id, name: u.username, role: u.role, avatar_v: u.avatar_v ?? null });
  }

  if (b.action === "changePassword") {
    if (!okPass(b.newPassword)) return json({ error: "La nueva contraseña debe tener entre 8 y 72 caracteres" }, 400);
    const { data } = await db.from("users").select("password_hash,token_version").eq("id", u.id).single();
    if (!data || !(await verifyPassword(String(b.current ?? ""), data.password_hash))) {
      return json({ error: "La contraseña actual no es correcta" }, 403);
    }
    if (b.newPassword === b.current) return json({ error: "La nueva contraseña debe ser distinta de la actual" }, 400);
    const tv = data.token_version + 1;   // cierra las demás sesiones
    const { error } = await db.from("users").update({ password_hash: await hashPassword(b.newPassword), token_version: tv, must_change_password: false }).eq("id", u.id);
    if (error) return json({ error: "No se pudo cambiar la contraseña" }, 500);
    return json({ ok: true, token: await signSession(u.id, tv) });   // este equipo sigue con la sesión abierta
  }

  // Vincular la cuenta propia con Discord (cada uno solo la suya)
  if (b.action === "discordStatus") {
    const { data } = await db.from("users").select("discord,discord_id").eq("id", u.id).single();
    return json({ linked: !!data?.discord_id, discord: data?.discord_id ? data.discord : null });
  }
  if (b.action === "discordCode") {
    const code = randomText(8, "ABCDEFGHJKMNPQRSTUVWXYZ23456789");
    const { error } = await db.from("discord_link_codes").upsert({ user_id: u.id, code, expires_at: new Date(Date.now() + 10 * 60000).toISOString() }, { onConflict: "user_id" });
    if (error) return json({ error: "No se pudo crear el código" }, 500);
    return json({ code, minutes: 10 });
  }
  if (b.action === "discordUnlink") {
    const { error } = await db.from("users").update({ discord_id: null }).eq("id", u.id);
    if (error) return json({ error: "No se pudo desvincular" }, 500);
    await db.from("discord_link_codes").delete().eq("user_id", u.id);
    return json({ ok: true });
  }

  if (u.role !== "moderator") return json({ error: "Solo moderadores" }, 403);

  // La cuenta propietaria no la puede tocar nadie más
  let target = "";
  if (["reset", "setRole", "setActive", "delete", "setDiscord"].includes(b.action)) {
    const { data: t } = await db.from("users").select("username,is_owner").eq("id", Number(b.id)).maybeSingle();
    if (!t) return json({ error: "Esa cuenta ya no existe" }, 404);
    if (t.is_owner && Number(b.id) !== u.id) return json({ error: "Esa es la cuenta propietaria: nadie más puede cambiarla" }, 403);
    target = t.username;
  }

  switch (b.action) {
    case "list": {
      const { data, error } = await db.from("users").select("id,username,role,active,last_login,discord,is_owner").order("username_lower");
      if (error) return json({ error: error.message }, 500);
      return json({ users: data });
    }
    case "create": {
      if (typeof b.username !== "string" || !NAME.test(b.username)) return json({ error: "Usuario inválido: 3 a 16 caracteres (letras, números o _)" }, 400);
      if (!okPass(b.password)) return json({ error: "La contraseña debe tener entre 8 y 72 caracteres" }, 400);
      const role = ["moderator", "beta"].includes(b.role) ? b.role : "player";
      const { error } = await db.from("users").insert({ username: b.username, password_hash: await hashPassword(b.password), role, must_change_password: true });
      if (error) return json({ error: error.code === "23505" ? "Ese usuario ya existe" : error.message }, error.code === "23505" ? 409 : 500);
      await audit(u, "crear cuenta", `${b.username} (${role})`);
      return json({ ok: true });
    }
    case "reset": {
      if (!okPass(b.password)) return json({ error: "La contraseña debe tener entre 8 y 72 caracteres" }, 400);
      // Las contraseñas de los moderadores solo las cambia cada uno desde "Mi cuenta"
      const { data: acc } = await db.from("users").select("role,token_version").eq("id", Number(b.id)).maybeSingle();
      if (!acc) return json({ error: "Esa cuenta ya no existe" }, 404);
      if (acc.role === "moderator") return json({ error: "La contraseña de un moderador solo la puede cambiar él mismo desde Mi cuenta" }, 403);
      const { error } = await db.from("users").update({
        password_hash: await hashPassword(b.password), failed_attempts: 0, locked_until: null,
        must_change_password: true,
        token_version: acc.token_version + 1,   // expulsa las sesiones abiertas de esa cuenta
      }).eq("id", Number(b.id));
      if (error) return json({ error: "No se pudo restablecer la contraseña" }, 500);
      await audit(u, "restablecer contraseña", target);
      return json({ ok: true });
    }
    case "setRole": {
      if (Number(b.id) === u.id) return json({ error: "No puedes cambiar tu propio rol" }, 400);
      if (!["player", "beta", "moderator"].includes(b.role)) return json({ error: "Rol inválido" }, 400);
      const { error } = await db.from("users").update({ role: b.role }).eq("id", Number(b.id));
      if (error) return json({ error: "No se pudo cambiar el rol" }, 500);
      await audit(u, "cambiar rol", `${target} -> ${b.role}`);
      return json({ ok: true });
    }
    case "setActive": {
      if (Number(b.id) === u.id) return json({ error: "No puedes desactivar tu propia cuenta" }, 400);
      const { error } = await db.from("users").update({ active: !!b.active }).eq("id", Number(b.id));
      if (error) return json({ error: "No se pudo cambiar el estado de la cuenta" }, 500);
      await audit(u, b.active ? "activar cuenta" : "desactivar cuenta", target);
      return json({ ok: true });
    }
    case "setDiscord": {
      const discord = String(b.discord ?? "").trim();
      if (discord && !/^[\p{L}\p{N}_.#-]{2,37}$/u.test(discord)) return json({ error: "Usuario de Discord inválido" }, 400);
      const { error } = await db.from("users").update({ discord: discord || null }).eq("id", Number(b.id));
      if (error) return json({ error: "No se pudo guardar el Discord" }, 500);
      await audit(u, "guardar Discord", target);
      return json({ ok: true });
    }
    case "delete": {
      const id = Number(b.id);
      if (id === u.id) return json({ error: "No puedes eliminar tu propia cuenta" }, 400);
      const { data: t } = await db.from("users").select("id,username,role").eq("id", id).maybeSingle();
      if (!t) return json({ error: "Esa cuenta ya no existe" }, 404);
      if (t.role === "moderator") return json({ error: "Primero convierte esa cuenta en jugador (\"Hacer jugador\") y luego podrás eliminarla" }, 400);
      const { error } = await db.from("users").delete().eq("id", id);   // las versiones que publicó conservan todo (created_by pasa a null)
      if (error) return json({ error: error.message }, 500);
      await audit(u, "eliminar cuenta", t.username);
      return json({ ok: true, username: t.username });
    }
    default:
      return json({ error: "Acción desconocida" }, 400);
  }
});
