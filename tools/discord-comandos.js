
const { DISCORD_APP_ID: app, DISCORD_BOT_TOKEN: token } = process.env;
if (!app || !token) { console.error("Faltan DISCORD_APP_ID o DISCORD_BOT_TOKEN"); process.exit(1); }

const text = (name, description, required = false) => ({ type: 3, name, description, required });
const everywhere = [0, 1];   // servidores y mensaje privado con el bot

const commands = [
  { name: "vincular", description: "Vincula tu Discord con tu cuenta del launcher", options: [text("codigo", "Código de Mi cuenta → Discord", true)] },
  { name: "recuperar", description: "Recibe una contraseña temporal para tu cuenta vinculada" },
  { name: "solicitar-cuenta", description: "Pide una cuenta del launcher", options: [text("usuario", "Tu nombre de usuario de Minecraft", true)] },
  { name: "perfil", description: "Muestra un perfil del launcher", options: [text("usuario", "Nombre de usuario (vacío: tú)")] },
  { name: "insignias", description: "Muestra las insignias de un jugador", options: [text("usuario", "Nombre de usuario (vacío: tú)")] },
  { name: "instancias", description: "Lista las instancias disponibles" },
  {
    name: "canal", description: "Canal de avisos de este servidor", contexts: [0], default_member_permissions: "32",   // Gestionar servidor
    options: [
      { type: 1, name: "configurar", description: "Elige dónde llegan los avisos", options: [{ type: 7, name: "canal", description: "Canal de texto o anuncios", required: true, channel_types: [0, 5] }] },
      { type: 1, name: "quitar", description: "Deja de enviar avisos a este servidor" },
    ],
  },
].map((c) => ({ contexts: everywhere, integration_types: [0], ...c }));

fetch(`https://discord.com/api/v10/applications/${app}/commands`, {
  method: "PUT", headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(commands),
}).then(async (r) => {
  if (!r.ok) { console.error("Discord respondió", r.status, await r.text()); process.exit(1); }
  console.log(`Listo: ${commands.length} comandos registrados.`);
});
