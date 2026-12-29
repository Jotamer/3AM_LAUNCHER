// Maximiza la ventana de Minecraft. El juego no tiene un argumento para abrirse maximizado,
// así que en Windows se espera a que aparezca su ventana y se maximiza desde fuera.
const { spawn } = require("child_process");
const path = require("path");

const script = (pid) => `
Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int c);'
$last = ""
for ($n = 0; $n -lt 600; $n++) {
  $p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue
  if (-not $p) { break }
  $title = $p.MainWindowTitle
  if ($p.MainWindowHandle -ne 0 -and $title -like "Minecraft*" -and $title -ne $last) {
    Start-Sleep -Milliseconds 700
    [void][W.U]::ShowWindowAsync($p.MainWindowHandle, 3)
    $last = $title
    if ($title -notlike "*Loading*") { break }
  }
  Start-Sleep -Milliseconds 500
}`;

function maximize(pid) {
  if (process.platform !== "win32" || !Number.isInteger(pid)) return;
  const exe = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const p = spawn(exe, ["-NoProfile", "-NonInteractive", "-Command", script(pid)], { windowsHide: true, stdio: "ignore" });
  p.on("error", (e) => console.warn("[Ventana] No se pudo maximizar:", e.message));
  p.unref();
}

module.exports = { maximize };
