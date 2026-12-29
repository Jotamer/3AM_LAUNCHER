import { audit, db, hashPassword, json, sha256 } from "../_shared/common.ts";
import { api, background, cut, embed, esc, notifyReply, notifySupport, ownerId, randomText, resetPassword, tryDm } from "../_shared/discord.ts";

// Recibe los comandos y botones del bot. Discord firma cada petición: sin firma válida no se hace nada.
const hex = (s: string) => new Uint8Array((s.match(/../g) ?? []).map((h) => parseInt(h, 16)));
async function signedByDiscord(req: Request, body: string) {
  const sig = req.headers.get("x-signature-ed25519") ?? "", time = req.headers.get("x-signature-timestamp") ?? "";
  if (!/^[0-9a-f]{128}$/i.test(sig) || !time) return false;
  try {
    const key = await crypto.subtle.importKey("raw", hex(Deno.env.get("DISCORD_PUBLIC_KEY") ?? ""), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, hex(sig), new TextEncoder().encode(time + body));
  } catch { return false; }
}

const PRIVATE = 64;   // respuesta que solo ve quien usó el comando
const say = (content: string) => ({ content });
const NOT_LINKED = "Primero vincula tu cuenta: en el launcher entra a **Mi cuenta → Discord**, genera un código y usa aquí `/vincular`.";

const linked = async (discordId: string) =>
  (await db.from("users").select("id,username,role,active,token_version").eq("discord_id", discordId).maybeSingle()).data;

const allowed = async (key: string, max: number, minutes: number) =>
  (await db.rpc("login_allowed", { p_key: key, p_max: max, p_minutes: minutes })).data !== false;

const ROLES: Record<string, string> = { player: "Jugador", beta: "Beta Tester", moderator: "Moderador" };
const BADGES: Record<string, string> = { played_event: "Participó", won_event: "Ganó", hosted_event: "Organizó" };

type Ctx = { discordId: string; discordName: string; guildId: string | null; options: Record<string, any> };

const commands: Record<string, (c: Ctx) => Promise<Record<string, unknown>>> = {
  async vincular({ discordId, discordName, options }) {
    if (!(await allowed("discord-link:" + discordId, 5, 15))) return say("Demasiados intentos. Espera unos minutos.");
    const code = String(options.codigo ?? "").trim().toUpperCase();
    const { data: row } = await db.from("discord_link_codes").select("user_id,expires_at").eq("code", code).maybeSingle();
    if (!row || Date.parse(row.expires_at) < Date.now()) return say("Ese código no existe o ya venció. Genera otro en el launcher.");
    const current = await linked(discordId);
    if (current && current.id !== row.user_id) return say(`Tu Discord ya está vinculado a **${esc(current.username)}**. Desvincúlalo primero desde el launcher.`);
    const { error } = await db.from("users").update({ discord_id: discordId, discord: discordName }).eq("id", row.user_id);
    if (error) return say("No se pudo vincular la cuenta. Inténtalo de nuevo.");
    await db.from("discord_link_codes").delete().eq("user_id", row.user_id);
    return say("Cuenta vinculada. Ya puedes usar `/perfil`, `/insignias`, `/instancias` y `/recuperar`.");
  },

  async recuperar({ discordId }) {
    const u = await linked(discordId);
    if (!u) return say("Tu Discord no está vinculado a ninguna cuenta. Usa la opción de recuperación del launcher y te contactarán.");
    if (!u.active) return say("Esa cuenta está desactivada. Habla con un moderador.");
    if (u.role === "moderator") return say("La contraseña de un moderador solo se puede cambiar desde Mi cuenta, en el launcher.");
    if (!(await allowed("discord-reset:" + discordId, 3, 60))) return say("Ya pediste varias contraseñas. Espera un rato.");
    const password = await resetPassword(u.id, u.token_version);
    await audit({ id: u.id, username: u.username }, "recuperar contraseña por Discord", u.username);
    return say(`Usuario: **${esc(u.username)}**\nContraseña temporal: \`${password}\`\nAl entrar tendrás que cambiarla. No la compartas.`);
  },

  async "solicitar-cuenta"({ discordId, discordName, options }) {
    const username = String(options.usuario ?? "").trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) return say("Usuario inválido: 3 a 16 caracteres (letras, números o _).");
    const current = await linked(discordId);
    if (current) return say(`Ya tienes la cuenta **${esc(current.username)}**. Si olvidaste la contraseña usa \`/recuperar\`.`);
    if (!(await allowed("discord-req:" + discordId, 3, 60)) || !(await allowed("discord-req", 60, 60))) return say("Hay demasiadas solicitudes. Espera un rato.");
    const { data, error } = await db.from("support_messages").insert({
      user_id: null, username: "3AM Launcher", role: "service", type: "Solicitud",
      message: `Se ha solicitado la creacion de una cuenta con el nombre de usuario ${username} (desde Discord: ${discordName})`,
      request: { kind: "create", username, discordId, discordName }, ip_hash: await sha256("discord:" + discordId),
    }).select("id").single();
    if (error) return say("No se pudo enviar la solicitud. Inténtalo de nuevo.");
    background(notifySupport(data.id));
    return say("Solicitud enviada. Si se aprueba, te llegará la contraseña por mensaje privado: deja abiertos tus mensajes privados.");
  },

  async perfil({ discordId, options }) {
    const me = await linked(discordId);
    if (!me) return say(NOT_LINKED);
    const name = String(options.usuario ?? me.username).trim().toLowerCase();
    const { data: u } = await db.from("users").select("id,username,role,discord_id,last_seen").eq("username_lower", name).eq("active", true).maybeSingle();
    if (!u) return say("No existe esa cuenta.");
    const { count } = await db.from("user_badges").select("id", { count: "exact", head: true }).eq("user_id", u.id);
    const seen = u.last_seen ? Math.floor(Date.parse(u.last_seen) / 1000) : 0;
    return { embeds: [embed(u.username, "", [
      ["Rol", ROLES[u.role] ?? u.role],
      ["Insignias", String(count ?? 0)],
      ["Discord", u.discord_id ? `<@${u.discord_id}>` : ""],
      ["Última vez en el launcher", seen ? `<t:${seen}:R>` : ""],
    ])] };
  },

  async insignias({ discordId, options }) {
    const me = await linked(discordId);
    if (!me) return say(NOT_LINKED);
    const name = String(options.usuario ?? me.username).trim().toLowerCase();
    const { data: u } = await db.from("users").select("id,username").eq("username_lower", name).eq("active", true).maybeSingle();
    if (!u) return say("No existe esa cuenta.");
    const { data } = await db.from("user_badges").select("awarded_at,badges(name,description,badge_type,event_name)").eq("user_id", u.id).order("awarded_at");
    const lines = (data ?? []).map((r: any) => r.badges).filter(Boolean)
      .map((b: any) => `**${esc(b.name)}** — ${BADGES[b.badge_type] ?? ""} en ${esc(b.event_name)}${b.description ? `\n${esc(b.description)}` : ""}`);
    return { embeds: [embed(`Insignias de ${u.username}`, lines.join("\n\n") || "Todavía no tiene insignias.")] };
  },

  async instancias({ discordId }) {
    const me = await linked(discordId);
    if (!me) return say(NOT_LINKED);
    const { data } = await db.from("instances").select("name,mc_version,loader,server_address,instance_versions(version,channel,variant)").order("code");
    const newest = (a: string, b: string) => b.localeCompare(a, undefined, { numeric: true });
    const fields = (data ?? []).map((i: any) => {
      const version = i.instance_versions.filter((v: any) => v.channel === "stable" && v.variant === "normal").map((v: any) => v.version).sort(newest)[0];
      if (!version) return null;   // solo en pruebas: no se muestra
      const loader = i.loader === "neoforge" ? "NeoForge" : i.loader === "fabric" ? "Fabric" : "";
      return { name: cut(i.name, 256), value: [`Versión ${version}`, [i.mc_version && `Minecraft ${i.mc_version}`, loader].filter(Boolean).join(" · "), i.server_address && `Servidor: \`${i.server_address}\``].filter(Boolean).join("\n") };
    }).filter(Boolean).slice(0, 25);
    return { embeds: [{ ...embed("Instancias", fields.length ? "" : "No hay instancias publicadas."), fields }] };
  },

  async canal({ discordId, guildId, options }) {
    if (discordId !== ownerId()) return say("Solo el dueño del bot puede elegir el canal de avisos.");
    if (!guildId) return say("Este comando se usa dentro de un servidor.");
    if (options.sub === "quitar") {
      await db.from("discord_channels").delete().eq("guild_id", guildId);
      return say("Este servidor ya no recibirá avisos.");
    }
    const channel = String(options.canal);
    try {
      await api(`/channels/${channel}/messages`, "POST", { embeds: [embed("Canal de avisos", "Aquí llegarán las versiones nuevas de las instancias y del launcher.")] });
    } catch {
      return say(`No puedo escribir en <#${channel}>. Dale al bot permiso para ver el canal, enviar mensajes e insertar enlaces.`);
    }
    await db.from("discord_channels").upsert({ guild_id: guildId, channel_id: channel, updated_at: new Date().toISOString() }, { onConflict: "guild_id" });
    return say(`Listo: los avisos de este servidor irán a <#${channel}>.`);
  },
};

// ---- Botones de los mensajes que recibe el dueño
const actor = async () => (await linked(ownerId())) ?? { id: null as any, username: "Discord" };
const done = (id: string, at: any) => api(`/channels/${at.channelId}/messages/${id}`, "PATCH", { components: [] }).catch(() => {});

async function markRead(id: number, by: string) {
  await db.from("support_messages").update({ read_at: new Date().toISOString(), read_by_name: by }).eq("id", id).is("read_at", null);
}

const releaseRequest = async (id: number) => { await db.from("support_messages").update({ resolved_at: null }).eq("id", id); };

async function resolveRequest(id: number, approve: boolean): Promise<string> {
  // Se reserva la solicitud antes de actuar: dos pulsaciones no crean ni cambian nada dos veces
  const now = new Date().toISOString();
  const { data: claimed } = await db.from("support_messages").update({ resolved_at: now }).eq("id", id).is("resolved_at", null).select("request");
  const r = claimed?.[0]?.request;
  if (!r) return "Esa solicitud ya fue atendida o ya no existe.";
  const who = await actor();
  await markRead(id, who.username);
  if (!approve) {
    if (r.discordId) await tryDm(r.discordId, say(`Tu solicitud de cuenta **${esc(r.username)}** fue rechazada.`));
    await audit(who, "rechazar solicitud", r.username);
    return `Solicitud de **${esc(r.username)}** rechazada.`;
  }

  const { data: u } = await db.from("users").select("id,username,role,active,token_version,discord_id").eq("username_lower", r.username.toLowerCase()).maybeSingle();
  let password: string, sendTo: string | null, username = r.username, verb: string;
  if (r.kind === "create") {
    if (u) { await releaseRequest(id); return `Ya existe una cuenta **${esc(u.username)}**: rechaza la solicitud o pide otro nombre.`; }
    password = randomText(12);
    const { error } = await db.from("users").insert({
      username, password_hash: await hashPassword(password), role: "player", must_change_password: true,
      ...(r.discordId ? { discord_id: r.discordId, discord: r.discordName } : {}),
    });
    if (error) { await releaseRequest(id); return "No se pudo crear la cuenta: " + esc(error.message); }
    sendTo = r.discordId ?? null; verb = "creada";
  } else {
    if (!u) return "Esa cuenta no existe: no hay nada que restaurar.";
    if (u.role === "moderator") return "La contraseña de un moderador solo la puede cambiar él mismo.";
    username = u.username;
    password = await resetPassword(u.id, u.token_version).catch(async (e) => { await releaseRequest(id); throw e; });
    sendTo = u.discord_id ?? null; verb = "restaurada";   // solo al Discord vinculado, nunca al nombre escrito en la solicitud
  }
  await audit(who, `aprobar solicitud (cuenta ${verb})`, username);
  const credentials = `Usuario: **${esc(username)}**\nContraseña temporal: \`${password}\`\nAl entrar tendrás que cambiarla.`;
  if (sendTo && (await tryDm(sendTo, say(`Tu cuenta del launcher fue ${verb}.\n${credentials}`)))) return `Cuenta **${esc(username)}** ${verb}. La contraseña se envió por privado a <@${sendTo}>.`;
  return `Cuenta **${esc(username)}** ${verb}. No pude enviarla por privado, así que pásasela tú:\n${credentials}`;
}

async function component(customId: string, at: { channelId: string; messageId: string }) {
  const [kind, action, raw] = customId.split(":");
  const id = Number(raw);
  if (kind === "req") {
    const text = await resolveRequest(id, action === "ok");
    const { data: m } = await db.from("support_messages").select("resolved_at").eq("id", id).maybeSingle();
    if (m?.resolved_at) await done(at.messageId, at);
    return say(text);
  }
  if (kind === "msg" && action === "read") {
    await markRead(id, (await actor()).username);
    await done(at.messageId, at);
    return say("Marcado como leído.");
  }
  return say("Botón desconocido.");
}

async function sendReply(id: number, reply: string) {
  if (reply.length < 2 || reply.length > 1000) return say("La respuesta debe tener entre 2 y 1000 caracteres.");
  const who = await actor();
  const { data, error } = await db.from("support_messages").update({ reply, replied_by: who.username, replied_at: new Date().toISOString(), reply_seen_at: null }).eq("id", id).select("id");
  if (error || !data?.length) return say("Ese mensaje ya no existe.");
  await markRead(id, who.username);
  background(notifyReply(id));
  return say("Respuesta enviada. El jugador la verá en el launcher.");
}

// Discord exige contestar en 3 segundos: se avisa "pensando…" y la respuesta se completa después
function deferred(i: any, work: () => Promise<Record<string, unknown>>) {
  background((async () => {
    const out = await work().catch((e) => { console.error("discord:", e); return say("Algo falló. Inténtalo de nuevo."); });
    // Si la respuesta está lista antes de que Discord reciba el "pensando…", el primer intento falla: se reintenta
    for (let n = 1; ; n++) {
      try { await api(`/webhooks/${i.application_id}/${i.token}/messages/@original`, "PATCH", { allowed_mentions: { parse: [] }, ...out }); break; }
      catch (e) { if (n === 4) throw e; await new Promise((r) => setTimeout(r, n * 500)); }
    }
  })());
  return json({ type: 5, data: { flags: PRIVATE } });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const body = await req.text();
  if (!(await signedByDiscord(req, body))) return json({ error: "Firma inválida" }, 401);
  const i = JSON.parse(body);
  if (i.type === 1) return json({ type: 1 });   // comprobación de Discord

  const user = i.member?.user ?? i.user;
  const isOwner = !!ownerId() && user?.id === ownerId();

  if (i.type === 2) {
    const run = commands[i.data.name];
    if (!run) return json({ type: 4, data: { flags: PRIVATE, content: "Comando desconocido." } });
    let list = i.data.options ?? [];
    const options: Record<string, any> = {};
    if (list[0]?.type === 1) { options.sub = list[0].name; list = list[0].options ?? []; }
    for (const o of list) options[o.name] = o.value;
    return deferred(i, () => run({ discordId: user.id, discordName: user.username, guildId: i.guild_id ?? null, options }));
  }

  // Los botones y el formulario de respuesta son solo del dueño
  if (!isOwner) return json({ type: 4, data: { flags: PRIVATE, content: "No autorizado." } });

  if (i.type === 3) {
    const [kind, action, id] = String(i.data.custom_id).split(":");
    if (kind === "msg" && action === "reply") {
      return json({ type: 9, data: { custom_id: `reply:${id}`, title: "Responder mensaje", components: [{ type: 1, components: [{ type: 4, custom_id: "text", label: "Respuesta", style: 2, min_length: 2, max_length: 1000, required: true }] }] } });
    }
    return deferred(i, () => component(i.data.custom_id, { channelId: i.channel_id, messageId: i.message.id }));
  }

  if (i.type === 5) {
    const [kind, id] = String(i.data.custom_id).split(":");
    const text = String(i.data.components?.[0]?.components?.[0]?.value ?? "").trim();
    if (kind === "reply") return deferred(i, () => sendReply(Number(id), text));
  }

  return json({ type: 4, data: { flags: PRIVATE, content: "Acción desconocida." } });
});
