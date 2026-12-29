// Changelogs del launcher, insignias y perfiles
const { ipcMain, dialog, nativeImage } = require("electron");
const fs = require("fs");
const path = require("path");
const api = require("../api");
const lanzamientos = require("../lanzamientos");
const { S, fail } = require("./estado");

ipcMain.handle("releases:list", async () => {
  try { return { ok: true, ...(await lanzamientos.releases()) }; } catch (e) { return fail(e); }
});

// El servidor comprueba el rol en cada acción
ipcMain.handle("badges", async (_e, body) => {
  try { return { ok: true, ...(await api.call("badges", { method: "POST", body })) }; } catch (e) { return fail(e); }
});

// Imagen de una insignia: se comprueba, se recorta al centro y se reduce a 128x128 antes de enviarla
const MAX_FILE = 5 * 1024 * 1024;
ipcMain.handle("badges:pick", async () => {
  const r = await dialog.showOpenDialog(S.win, { title: "Elige la imagen de la insignia", properties: ["openFile"], filters: [{ name: "Imágenes", extensions: ["png", "jpg", "jpeg"] }] });
  if (r.canceled || !r.filePaths[0]) return { ok: true, canceled: true };
  const file = r.filePaths[0];
  try {
    if (!/\.(png|jpe?g)$/i.test(file)) return { ok: false, error: "Usa una imagen PNG o JPG." };
    if (fs.statSync(file).size > MAX_FILE) return { ok: false, error: "La imagen pesa demasiado (máximo 5 MB)." };
    const img = nativeImage.createFromPath(file);
    if (img.isEmpty()) return { ok: false, error: "No se pudo leer la imagen. Usa un archivo PNG o JPG." };
    const { width, height } = img.getSize(), s = Math.min(width, height);
    const png = img.crop({ x: Math.floor((width - s) / 2), y: Math.floor((height - s) / 2), width: s, height: s })
      .resize({ width: 128, height: 128, quality: "best" }).toPNG();
    return { ok: true, name: path.basename(file), image: png.toString("base64") };
  } catch (e) { return fail(e); }
});
