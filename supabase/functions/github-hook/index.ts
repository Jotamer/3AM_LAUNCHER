import { db, json } from "../_shared/common.ts";
import { announce, cut, embed } from "../_shared/discord.ts";

// GitHub avisa aquí cuando se publica una versión nueva del launcher.
async function signedByGithub(req: Request, body: string) {
  const secret = Deno.env.get("GITHUB_WEBHOOK_SECRET") ?? "";
  const sig = /^sha256=([0-9a-f]{64})$/.exec(req.headers.get("x-hub-signature-256") ?? "")?.[1];
  if (!secret || !sig) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, new Uint8Array(sig.match(/../g)!.map((h) => parseInt(h, 16))), new TextEncoder().encode(body));
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const body = await req.text();
  if (!(await signedByGithub(req, body))) return json({ error: "Firma inválida" }, 401);
  if (req.headers.get("x-github-event") !== "release") return json({ ok: true });

  const b = JSON.parse(body);
  const r = b.release;
  const repo = Deno.env.get("LAUNCHER_REPO") ?? "Jotamer/3AM_Launcher";
  if (b.action !== "published" || b.repository?.full_name !== repo || !r || r.draft || r.prerelease) return json({ ok: true });

  const { error } = await db.from("discord_announcements").insert({ key: `launcher:${r.tag_name}` });
  if (error) return json({ ok: true });   // ya se avisó
  const version = String(r.tag_name).replace(/^v/, "");
  await announce({ embeds: [{ ...embed(`Nueva versión del launcher: ${version}`, cut(String(r.body ?? "").trim() || "El launcher se actualiza solo al abrirlo.", 3500)), url: r.html_url }] });
  return json({ ok: true });
});
