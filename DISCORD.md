# Bot de Discord del launcher

No necesita un servidor aparte: Discord llama a las funciones de Supabase.

## Instalación (una sola vez)

1. **Crea la aplicación** en https://discord.com/developers/applications → *New Application*.
   - En *General Information* copia **Application ID** y **Public Key**.
   - En *Bot* pulsa *Reset Token* y copia el **token**. Desactiva **Public Bot** para que solo tú puedas agregarlo a servidores.
   - En *Installation* deja solo *Guild Install*. Si Discord no te deja desactivar Public Bot, primero pon *Install Link* en *None*.
2. **Copia tu ID de Discord**: Ajustes → Avanzado → activa *Modo desarrollador*; luego clic derecho sobre tu nombre → *Copiar ID de usuario*.
3. **Base de datos:** en Supabase → SQL Editor ejecuta `supabase/update-discord.sql`.
4. **Secretos y funciones** (en la carpeta del proyecto). No pegues estas claves en chats ni las subas a GitHub:
   ```
   npx supabase secrets set DISCORD_PUBLIC_KEY=... DISCORD_BOT_TOKEN=... DISCORD_OWNER_ID=... GITHUB_WEBHOOK_SECRET=clave_larga_aleatoria
   npx supabase functions deploy --no-verify-jwt
   ```
   Las funciones usan también `GH_TOKEN` y `GH_REPO`, que ya tienes puestos.
5. **Conecta Discord con Supabase:** en *General Information*, en *Interactions Endpoint URL*, pon
   `https://rwwevadglghcwyrjccio.supabase.co/functions/v1/discord` y guarda. Discord la comprueba al guardar.
6. **Registra los comandos** (PowerShell):
   ```
   $env:DISCORD_APP_ID="..."; $env:DISCORD_BOT_TOKEN="..."; node tools/discord-comandos.js
   ```
7. **Agrega el bot a tu servidor** abriendo (con tu Application ID):
   `https://discord.com/oauth2/authorize?client_id=APPLICATION_ID&scope=bot+applications.commands&permissions=19456`
   (ver canales, enviar mensajes e insertar enlaces).
   Para que pueda escribirte por privado, debéis compartir un servidor y tú tener abiertos los mensajes privados de ese servidor.
8. **Elige el canal de avisos** en el servidor: `/canal configurar`.
9. **Avisos del launcher:** en GitHub, repositorio `Jotamer/3AM_Launcher` → Settings → Webhooks → *Add webhook*:
   - Payload URL: `https://rwwevadglghcwyrjccio.supabase.co/functions/v1/github-hook`
   - Content type: `application/json`
   - Secret: el mismo `GITHUB_WEBHOOK_SECRET`
   - *Let me select individual events* → solo **Releases**.

## Comandos

| Comando | Quién | Qué hace |
|---|---|---|
| `/vincular codigo` | Cualquiera | Une su Discord con su cuenta (código de Mi cuenta → Discord, dura 10 minutos) |
| `/recuperar` | Vinculados | Contraseña temporal, visible solo para quien la pide. No sirve para moderadores |
| `/solicitar-cuenta usuario` | Cualquiera | Te llega la solicitud; si apruebas, la contraseña va por privado |
| `/perfil`, `/insignias`, `/instancias` | Vinculados | Las respuestas solo las ve quien usa el comando |
| `/canal configurar` / `quitar` | Solo tú | Canal de avisos de ese servidor |

## Lo que recibes por privado

Cada mensaje de soporte y cada solicitud, con tipo, usuario, rol, Discord, fecha y el log adjunto en los reportes de bugs.
Botones: *Marcar como leído*, *Responder*, *Aprobar* y *Rechazar*. Solo funcionan con tu cuenta de Discord.

## Avisos en los canales

- Instancia nueva o versión nueva **pública** (las testing se avisan al hacerlas públicas), con sus notas.
- Versión nueva del launcher, al publicar el release en GitHub.
