import { audit, db, json, requireUser } from "../_shared/common.ts";
import { announceVersion, background } from "../_shared/discord.ts";

const VERSION = /^(testing )?\d+\.\d+\.\d+$/;   // "testing " solo lo envían launchers anteriores a 1.3.2
const LOADERS = ["fabric", "neoforge"];
const MC_VERSION = /^\d+\.\d+(\.\d+)?$/;
const LOADER_VERSION = /^[0-9A-Za-z.+_-]{1,40}$/;

// Solo moderadores. { check:true } consulta si el código ya existe sin guardar nada.
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const u = await requireUser(req);
  if (u instanceof Response) return u;
  if (u.role !== "moderator") return json({ error: "Solo moderadores" }, 403);

  const b = await req.json().catch(() => ({}));
  const code = Number(b.code);
  if (!Number.isInteger(code) || code < 1) return json({ error: "El código debe ser un entero positivo" }, 400);
  const raw = typeof b.version === "string" ? b.version.trim() : "";
  if (raw && !VERSION.test(raw)) return json({ error: 'Versión inválida. Usa el formato "1.1.1"' }, 400);
  const version = raw.replace(/^testing /, "");
  const testing = !!b.testing || raw !== version;
  const variant = b.variant === "optimizada" ? "optimizada" : "normal";

  const { data: inst } = await db.from("instances").select("name,mc_version,loader,loader_version").eq("code", code).maybeSingle();
  let versionExists = false;
  if (inst && version) {
    const { data } = await db.from("instance_versions").select("id").eq("instance_code", code).eq("version", version).eq("variant", variant).maybeSingle();
    versionExists = !!data;
  }
  // La variante optimizada acompaña a una versión común que ya existe
  if (version && variant === "optimizada") {
    const { data: base } = await db.from("instance_versions").select("channel").eq("instance_code", code).eq("version", version).eq("variant", "normal").maybeSingle();
    if (!base) return json({ error: `Primero sube la versión ${version} común` }, 400);
    // Si no, los jugadores verían solo la optimizada de una versión que aún está en pruebas
    if (base.channel === "testing" && !testing) return json({ error: `La versión ${version} común sigue en testing: sube la optimizada como testing, o publica antes la común` }, 400);
  }
  if (b.check) return json({
    exists: !!inst, name: inst?.name ?? null, versionExists,
    mcVersion: inst?.mc_version ?? null, loader: inst?.loader ?? null, loaderVersion: inst?.loader_version ?? null,
  });

  if (!version) return json({ error: "Falta la versión" }, 400);
  if (versionExists) return json({ error: "Esa versión ya existe en esta instancia" }, 409);
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 60) : "";
  if (!inst && !name) return json({ error: "Falta el nombre de la instancia" }, 400);
  if (!b.assetId || !b.sha256 || !b.size) return json({ error: "Faltan datos del archivo" }, 400);

  // Instancia nueva: el loader y la versión de Minecraft se eligen una sola vez, al crearla.
  const loader = typeof b.loader === "string" ? b.loader : "";
  const mcVersion = typeof b.mcVersion === "string" ? b.mcVersion.trim() : "";
  const loaderVersion = typeof b.loaderVersion === "string" ? b.loaderVersion.trim() : "";
  if (!inst) {
    if (!LOADERS.includes(loader)) return json({ error: "Loader inválido (fabric o neoforge)" }, 400);
    if (!MC_VERSION.test(mcVersion)) return json({ error: "Versión de Minecraft inválida" }, 400);
    if (!LOADER_VERSION.test(loaderVersion)) return json({ error: "Versión del loader inválida" }, 400);
  }

  // Cada versión del modpack guarda su propia versión del loader
  if (loaderVersion && !LOADER_VERSION.test(loaderVersion)) return json({ error: "Versión del loader inválida" }, 400);

  // La instancia (si es nueva) y su versión se crean en una sola transacción: o las dos, o ninguna
  const { error } = await db.rpc("publish_version", {
    p_instance: inst ? {} : { code, name, mc_version: mcVersion, loader, loader_version: loaderVersion },
    p_version: {
    loader_version: loaderVersion || inst?.loader_version || null,
    instance_code: code,
    version,
    variant,
    channel: testing ? "testing" : "stable",
    release_tag: typeof b.releaseTag === "string" && /^inst-\d+-[\w.-]{1,60}$/.test(b.releaseTag) ? b.releaseTag : `inst-${code}-${raw.replace(/\s+/g, "-")}`,
    github_asset_id: b.assetId,
    changelog_asset_id: b.changelogAssetId ? Number(b.changelogAssetId) : null,   // opcional
    sha256: b.sha256,
    size: b.size,
    created_by: u.id,
    },
  });
  if (error) return json({ error: error.message }, 500);

  await audit(u, "publicar versión", `${code} ${version}`);
  // Las testing no se anuncian hasta hacerlas públicas; la optimizada acompaña a la común, ya anunciada
  if (!testing && variant === "normal") background(announceVersion(code, version));
  return json({ created: !inst, name: inst?.name ?? name });
});
