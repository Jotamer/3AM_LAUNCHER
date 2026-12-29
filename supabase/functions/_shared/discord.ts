import { db, hashPassword } from "./common.ts";

// Funciones compartidas del bot de Discord. Si faltan los secretos, todo esto no hace nada:
// el launcher sigue funcionando igual sin el bot.
const API = "https://discord.com/api/v10";
const COLOR = 0xfe1c62;

const env = (k: string) => Deno.env.get(k) ?? "";
export const ownerId = () => env("DISCORD_OWNER_ID");
export const enabled = () => !!env("DISCORD_BOT_TOKEN");

// El texto lo escriben los jugadores: sin esto podrían colar enlaces disfrazados o romper el formato
export const esc = (s: unknown) => String(s ?? "").replace(/([\\*_~`|>\[\]()#<])/g, "\\$1");
export const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

// Trabajo que sigue después de responder (avisos): no debe demorar ni romper la petición
export function background(p: Promise<unknown>) {
  const safe = p.catch((e) => console.error("discord:", e?.message ?? e));
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(safe);
  return safe;
}

export async function api(path: string, method = "GET", body?: unknown, file?: { name: string; text: string }) {
  const headers: Record<string, string> = { Authorization: `Bot ${env("DISCORD_BOT_TOKEN")}` };
  let payload: BodyInit | undefined;
  if (file) {
    const form = new FormData();
    form.append("payload_json", JSON.stringify(body));
    form.append("files[0]", new Blob([file.text], { type: "text/plain" }), file.name);
    payload = form;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const r = await fetch(API + path, { method, headers, body: payload });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(`Discord ${r.status} ${data?.message ?? ""}`), { code: data?.code });
  return data;
}

const noMentions = { allowed_mentions: { parse: [] as string[] } };

export async function dm(userId: string, message: Record<string, unknown>, file?: { name: string; text: string }) {
  const channel = await api("/users/@me/channels", "POST", { recipient_id: userId });
  return api(`/channels/${channel.id}/messages`, "POST", { ...noMentions, ...message }, file);
}
// true si llegó (la persona puede tener los mensajes privados cerrados)
export const tryDm = (userId: string, message: Record<string, unknown>) =>
  dm(userId, message).then(() => true, (e) => { console.error("discord:", e.message); return false; });

export const embed = (title: string, description = "", fields: [string, string][] = []) => ({
  title: cut(title, 256),
  description: cut(description, 4000),
  color: COLOR,
  fields: fields.filter(([, v]) => v).map(([name, value]) => ({ name, value: cut(value, 1024), inline: true })),
});

const button = (label: string, custom_id: string, style: number) => ({ type: 2, label, custom_id, style });

// ---- Mensajes de soporte al privado del dueño, con todos los detalles
const ROLES: Record<string, string> = { player: "Jugador", beta: "Beta Tester", moderator: "Moderador", service: "Servicio" };

export async function notifySupport(id: number) {
  if (!enabled() || !ownerId()) return;
  const { data: m } = await db.from("support_messages").select("id,user_id,username,role,type,type_detail,message,log,request,created_at").eq("id", id).maybeSingle();
  if (!m) return;
  const account = m.user_id ? (await db.from("users").select("discord,discord_id").eq("id", m.user_id).maybeSingle()).data : null;
  const unix = Math.floor(Date.parse(m.created_at) / 1000);
  const buttons = m.request
    ? [button("Aprobar", `req:ok:${m.id}`, 3), button("Rechazar", `req:no:${m.id}`, 4)]
    : [button("Marcar como leído", `msg:read:${m.id}`, 2)];
  if (m.user_id) buttons.push(button("Responder", `msg:reply:${m.id}`, 1));
  await dm(ownerId(), {
    embeds: [embed(`${m.type}${m.type_detail ? `: ${m.type_detail}` : ""}`, esc(m.message), [
      ["De", esc(m.username)],
      ["Rol", ROLES[m.role] ?? m.role],
      ["Discord", account?.discord_id ? `<@${account.discord_id}>` : esc(account?.discord)],
      ["Enviado", unix ? `<t:${unix}:f>` : ""],
      ["Mensaje", `#${m.id}`],
    ])],
    components: [{ type: 1, components: buttons }],
  }, m.log ? { name: `log-mensaje-${m.id}.txt`, text: m.log } : undefined);
}

// La respuesta de un moderador también llega por privado al jugador, si vinculó su Discord
export async function notifyReply(messageId: number) {
  if (!enabled()) return;
  const { data: m } = await db.from("support_messages").select("user_id,type,message,reply,replied_by").eq("id", messageId).maybeSingle();
  if (!m?.user_id || !m.reply) return;
  const { data: u } = await db.from("users").select("discord_id").eq("id", m.user_id).maybeSingle();
  if (!u?.discord_id) return;
  await tryDm(u.discord_id, {
    embeds: [embed(`Respuesta a tu mensaje (${m.type})`, `${esc(m.reply)}\n\n**Tu mensaje:**\n${esc(cut(m.message, 500))}`, [["Respondió", esc(m.replied_by)]])],
  });
}

// ---- Avisos en el canal elegido de cada servidor
export async function announce(message: Record<string, unknown>) {
  if (!enabled()) return;
  const { data } = await db.from("discord_channels").select("guild_id,channel_id");
  for (const c of data ?? []) {
    try { await api(`/channels/${c.channel_id}/messages`, "POST", { ...noMentions, ...message }); }
    catch (e: any) {
      console.error("discord:", c.guild_id, e.message);
      if (e.code === 10003) await db.from("discord_channels").delete().eq("guild_id", c.guild_id);   // el canal ya no existe
    }
  }
}

// Notas de una versión del modpack (asset privado de GitHub)
async function changelogText(assetId: number) {
  const gh = await fetch(`https://api.github.com/repos/${env("GH_REPO")}/releases/assets/${assetId}`, {
    headers: { Authorization: `Bearer ${env("GH_TOKEN")}`, Accept: "application/octet-stream", "User-Agent": "launcher-eventos" },
    redirect: "manual",
  });
  const url = gh.headers.get("location");
  if (!url) return "";
  const file = await fetch(url);
  return file.ok ? (await file.text()).replace(/^\uFEFF/, "").trim() : "";
}

export async function announceVersion(code: number, version: string) {
  if (!enabled()) return;
  const { data: i } = await db.from("instances").select("name,mc_version,loader,loader_version").eq("code", code).maybeSingle();
  const { data: v } = await db.from("instance_versions").select("changelog_asset_id,loader_version").eq("instance_code", code).eq("version", version).eq("variant", "normal").maybeSingle();
  if (!i || !v) return;
  // "Nueva instancia" si es su primera versión pública (también cuando antes estuvo en pruebas)
  const { count } = await db.from("instance_versions").select("id", { count: "exact", head: true }).eq("instance_code", code).eq("channel", "stable").eq("variant", "normal");
  const notes = v.changelog_asset_id ? await changelogText(v.changelog_asset_id).catch(() => "") : "";
  const loader = i.loader === "neoforge" ? "NeoForge" : i.loader === "fabric" ? "Fabric" : "";
  await announce({
    embeds: [embed((count ?? 0) <= 1 ? `Nueva instancia: ${i.name}` : `${i.name} se actualizó`, cut(notes, 3500), [
      ["Versión", version],
      ["Minecraft", i.mc_version ?? ""],
      ["Loader", `${loader} ${v.loader_version ?? i.loader_version ?? ""}`.trim()],
    ])],
  });
}

// ---- Contraseña temporal (sin 0/O ni 1/l/I, para copiarla sin errores)
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function randomText(length: number, alphabet = ALPHABET) {
  const out: string[] = [];
  const limit = 256 - (256 % alphabet.length);   // se descartan bytes para que todas las letras sean igual de probables
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) if (b < limit && out.length < length) out.push(alphabet[b % alphabet.length]);
  }
  return out.join("");
}

// Pone una contraseña temporal: hay que cambiarla al entrar y se cierran las sesiones abiertas
export async function resetPassword(userId: number, tokenVersion: number) {
  const password = randomText(12);
  const { error } = await db.from("users").update({
    password_hash: await hashPassword(password), failed_attempts: 0, locked_until: null,
    must_change_password: true, token_version: tokenVersion + 1,
  }).eq("id", userId);
  if (error) throw new Error("No se pudo cambiar la contraseña");
  return password;
}
