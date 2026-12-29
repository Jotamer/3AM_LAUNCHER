import { audit, db, json, requireUser } from "../_shared/common.ts";

// Insignias. Ver una insignia o un perfil: cualquier usuario con sesión.
// Crear, borrar, otorgar y quitar: solo moderadores (el rol se lee de la base en cada llamada).
const BUCKET = "Insignias";
const MAX_BYTES = 300 * 1024;
const MAX_SIDE = 256;
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const TYPES = ["played_event", "won_event", "hosted_event"];
const FIELDS = "id,name,description,badge_type,event_name";

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function toB64(a: Uint8Array) {
  let s = "";
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
  return btoa(s);
}
const id = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : 0);

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const u = await requireUser(req);
  if (u instanceof Response) return u;
  const b = await req.json().catch(() => ({}));

  // Perfil público de un usuario (ventana al pulsar en "Usuarios conectados")
  if (b.action === "profile") {
    const { data: user } = await db.from("users").select("id,username,role,avatar_v").eq("id", id(b.userId)).eq("active", true).maybeSingle();
    if (!user) return json({ error: "Esa cuenta ya no existe" }, 404);
    const { data, error } = await db.from("user_badges").select(`awarded_at,badges(${FIELDS})`).eq("user_id", user.id).order("awarded_at");
    if (error) return json({ error: error.message }, 500);
    return json({ user, badges: (data ?? []).map((r: any) => r.badges).filter(Boolean) });
  }

  if (b.action === "image") {
    const { data: row } = await db.from("badges").select("image_url").eq("id", id(b.id)).maybeSingle();
    if (!row?.image_url) return json({ image: null });
    const { data, error } = await db.storage.from(BUCKET).download(row.image_url);
    if (error || !data) return json({ image: null });
    return json({ image: toB64(new Uint8Array(await data.arrayBuffer())) });
  }

  if (u.role !== "moderator") return json({ error: "Solo moderadores" }, 403);

  // Todas las insignias, con quién las tiene
  if (b.action === "list") {
    const { data, error } = await db.from("badges").select(`${FIELDS},user_badges(user_id)`).order("created_at", { ascending: false });
    if (error) return json({ error: error.message }, 500);
    return json({ badges: (data ?? []).map(({ user_badges, ...x }: any) => ({ ...x, holders: (user_badges ?? []).map((h: any) => h.user_id) })) });
  }

  if (b.action === "create") {
    const name = String(b.name ?? "").trim(), description = String(b.description ?? "").trim(), event = String(b.eventName ?? "").trim();
    if (!name || [...name].length > 40) return json({ error: "El nombre debe tener entre 1 y 40 caracteres." }, 400);
    if ([...description].length > 50) return json({ error: "La descripción admite 50 caracteres como máximo." }, 400);
    if (!TYPES.includes(b.type)) return json({ error: "Tipo de insignia inválido." }, 400);
    if (!event || [...event].length > 80) return json({ error: "Elige el evento (instancia) de la insignia." }, 400);
    if (typeof b.image !== "string" || b.image.length > MAX_BYTES * 1.4) return json({ error: "La imagen es demasiado grande." }, 400);
    let bytes: Uint8Array;
    try { bytes = fromB64(b.image); } catch { return json({ error: "Imagen inválida." }, 400); }
    if (bytes.length < 60 || bytes.length > MAX_BYTES || !PNG_SIG.every((v, i) => bytes[i] === v)) return json({ error: "Imagen inválida." }, 400);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const w = dv.getUint32(16), h = dv.getUint32(20);
    if (!w || !h || w > MAX_SIDE || h > MAX_SIDE) return json({ error: `La imagen debe medir como máximo ${MAX_SIDE}x${MAX_SIDE}.` }, 400);

    const { data: row, error } = await db.from("badges")
      .insert({ name, description, badge_type: b.type, event_name: event, created_by: u.id }).select("id").single();
    if (error) return json({ error: error.message }, 500);
    const file = `${row.id}.png`;
    const up = await db.storage.from(BUCKET).upload(file, bytes, { contentType: "image/png", upsert: true });
    const saved = up.error ? null : await db.from("badges").update({ image_url: file }).eq("id", row.id);
    if (up.error || saved?.error) {
      await db.from("badges").delete().eq("id", row.id);
      return json({ error: `No se pudo guardar la imagen. Revisa que exista el bucket "${BUCKET}" en Storage.` }, 500);
    }
    await audit(u, "crear insignia", `${name} (${event})`);
    return json({ ok: true, id: row.id });
  }

  const { data: badge } = await db.from("badges").select("id,name,image_url").eq("id", id(b.badgeId)).maybeSingle();
  if (!badge) return json({ error: "Esa insignia ya no existe" }, 404);

  if (b.action === "delete") {
    const { error } = await db.from("badges").delete().eq("id", badge.id);   // user_badges se borra en cascada
    if (error) return json({ error: error.message }, 500);
    if (badge.image_url) await db.storage.from(BUCKET).remove([badge.image_url]);
    await audit(u, "borrar insignia", badge.name);
    return json({ ok: true });
  }

  if (b.action === "award" || b.action === "revoke") {
    const { data: target } = await db.from("users").select("id,username").eq("id", id(b.userId)).maybeSingle();
    if (!target) return json({ error: "Esa cuenta ya no existe" }, 404);
    const { error } = b.action === "award"
      ? await db.from("user_badges").upsert({ user_id: target.id, badge_id: badge.id, awarded_by: u.id }, { onConflict: "user_id,badge_id", ignoreDuplicates: true })
      : await db.from("user_badges").delete().eq("user_id", target.id).eq("badge_id", badge.id);
    if (error) return json({ error: error.message }, 500);
    await audit(u, b.action === "award" ? "otorgar insignia" : "quitar insignia", `${badge.name} -> ${target.username}`);
    return json({ ok: true });
  }

  return json({ error: "Acción desconocida" }, 400);
});
