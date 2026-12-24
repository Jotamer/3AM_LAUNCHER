// Argumentos de Java que escribe el jugador
// Separa por espacios (respeta comillas). Cada argumento debe empezar con "-".
// -Xmx/-Xms se rechazan: la memoria se elige en su propio campo.
function parseJvmArgs(text) {
  const args = (String(text || "").match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || []).map((a) => a.replace(/"([^"]*)"|'([^']*)'/g, "$1$2"));
  for (const a of args) {
    if (!a.startsWith("-")) return { error: `Argumento inválido: "${a}". Cada argumento debe empezar con "-" (ejemplo: -XX:+UseG1GC).` };
    if (/^-X(mx|ms)/i.test(a)) return { error: `"${a}" no se puede usar aquí: la memoria se configura en el campo de RAM.` };
    if (/^-(cp|classpath|jar)$/i.test(a) || /^--class-path/i.test(a)) return { error: `"${a}" no está permitido: lo gestiona el launcher.` };
  }
  return { args };
}

module.exports = { parseJvmArgs };
