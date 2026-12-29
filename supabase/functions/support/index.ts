import { db, json, requireUser } from "../_shared/common.ts";
import { background, notifyReply, notifySupport } from "../_shared/discord.ts";

const MAX_LEN = 1000;          // caracteres por mensaje
const MAX_PER_HOUR = 5;        // mensajes que un mismo jugador puede enviar por hora (evita spam)
const TYPES = ["Solicitud", "Reporte de Bugs", "Pregunta", "Comentario/Idea", "Reporte de Jugador", "Otro"];
// Acepta el tipo sin importar mayúsculas ("Reporte de bugs" = "Reporte de Bugs") y devuelve el nombre oficial.
const canonType = (t: unknown) => TYPES.find((x) => x.toLowerCase() === String(t ?? "").trim().toLowerCase());

// Cualquier usuario: send.
// Solo moderadores: unread (cuántos hay sin leer), list, markRead, delete.
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const u = await requireUser(req);
  if (u instanceof Response) return u;
  const b = await req.json().catch(() => ({}));

  if (b.action === "send") {
    const message = typeof b.message === "string" ? b.message.trim() : "";
    if (message.length < 3) return json({ error: "Escribe tu mensaje antes de enviarlo." }, 400);
    if (message.length > MAX_LEN) return json({ error: `El mensaje es demasiado largo (máximo ${MAX_LEN} caracteres).` }, 400);

    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count } = await db.from("support_messages").select("id", { count: "exact", head: true }).eq("user_id", u.id).gte("created_at", since);
    if ((count ?? 0) >= MAX_PER_HOUR) return json({ error: "Enviaste varios mensajes seguidos. Espera un rato antes de enviar otro." }, 429);

    // Tipo del mensaje. "Otro" lleva su motivo escrito por el jugador (también se acepta el formato antiguo "Otro: motivo").
    const raw = typeof b.type === "string" ? b.type.trim() : "";
    const old = /^otro\s*:\s*(.+)$/i.exec(raw);
    let type = old ? "Otro" : canonType(raw) ?? "Comentario/Idea";
    let typeDetail: string | null = null;
    if (type === "Otro") {
      typeDetail = (old ? old[1] : typeof b.typeDetail === "string" ? b.typeDetail : "").trim().slice(0, 60);
      if (typeDetail.length < 3) return json({ error: "Escribe el motivo de tu mensaje (mínimo 3 caracteres)." }, 400);
    }
    const { data: row, error } = await db.from("support_messages").insert({
      user_id: u.id, username: u.username, role: u.role, type, type_detail: typeDetail, message,
      // Registro de la última sesión de juego (solo en reportes de bugs)
      log: type === "Reporte de Bugs" && typeof b.log === "string" && b.log ? b.log.slice(-40000) : null,
    }).select("id").single();
    if (error) return json({ error: error.message }, 500);
    background(notifySupport(row.id));
    return json({ ok: true });
  }

  // Mensajes propios y sus respuestas
  if (b.action === "mine") {
    const { data, error } = await db.from("support_messages").select("id,type,message,created_at,reply,replied_by,replied_at")
      .eq("user_id", u.id).order("id", { ascending: false }).limit(20);
    if (error) return json({ error: error.message }, 500);
    await db.from("support_messages").update({ reply_seen_at: new Date().toISOString() }).eq("user_id", u.id).not("reply", "is", null).is("reply_seen_at", null);
    return json({ messages: data ?? [] });
  }

  if (u.role !== "moderator") return json({ error: "Solo moderadores" }, 403);

  switch (b.action) {
    case "reply": {
      const reply = String(b.reply ?? "").trim();
      if (reply.length < 2 || reply.length > MAX_LEN) return json({ error: `Escribe una respuesta (máximo ${MAX_LEN} caracteres).` }, 400);
      const now = new Date().toISOString();
      const { data, error } = await db.from("support_messages").update({ reply, replied_by: u.username, replied_at: now, reply_seen_at: null }).eq("id", Number(b.id)).select("id");
      if (error) return json({ error: error.message }, 500);
      if (!data?.length) return json({ error: "Ese mensaje ya no existe" }, 404);
      background(notifyReply(Number(b.id)));
      return json({ ok: true });
    }
    case "log": {
      const { data, error } = await db.from("support_messages").select("log").eq("id", Number(b.id)).maybeSingle();
      if (error) return json({ error: error.message }, 500);
      return json({ log: data?.log ?? null });
    }
    case "unread": {
      const { count, error } = await db.from("support_messages").select("id", { count: "exact", head: true }).is("read_at", null);
      if (error) return json({ error: error.message }, 500);
      return json({ count: count ?? 0 });
    }
    case "list": {
      let q = db.from("support_messages")
        .select("id,username,role,type,type_detail,message,has_log,reply,replied_by,created_at,read_at,read_by_name,users(role)")
        .order("id", { ascending: false }).limit(101);
      if (Number.isInteger(b.before)) q = q.lt("id", b.before);
      const { data, error } = await q;
      if (error) return json({ error: error.message }, 500);
      // El rol que se muestra es el actual de la cuenta; si la cuenta ya no existe, el que tenía al enviar el mensaje.
      return json({ more: (data ?? []).length > 100, messages: (data ?? []).slice(0, 100).map(({ users, ...m }: any) => ({ ...m, role: users?.role ?? m.role })) });
    }
    case "markRead": {
      let q = db.from("support_messages").update({ read_at: new Date().toISOString(), read_by_name: u.username }).is("read_at", null);
      if (!b.all) {
        const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter(Number.isInteger) : [];
        if (!ids.length) return json({ error: "Falta el mensaje" }, 400);
        q = q.in("id", ids);
      }
      const { error } = await q;
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }
    case "delete": {
      const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter(Number.isInteger) : [];
      if (!ids.length) return json({ error: "Falta el mensaje" }, 400);
      const { error } = await db.from("support_messages").delete().in("id", ids);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }
    default:
      return json({ error: "Acción desconocida" }, 400);
  }
});
