// Changelogs del launcher: los releases de GitHub, guardados en disco para no agotar el límite de la API
// (60 consultas por hora sin cuenta) y poder leerlos sin conexión.
const fs = require("fs");
const path = require("path");
const store = require("./store");
const cfg = require("../config.json");

const CACHE = "lanzamientos.json";
const FRESH_MS = 15 * 60 * 1000;

const cmp = (a, b) => {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};

// Las notas que vienen dentro del launcher (cambios*.md): sirven si un release no tiene texto o no hay conexión
function bundled(root = path.join(__dirname, "..")) {
  const out = {};
  let files = [];
  try { files = fs.readdirSync(root).filter((f) => /^cambios(-\d+\.\d+\.\d+)?\.md$/.test(f)); } catch {}
  for (const f of files) {
    for (const part of fs.readFileSync(path.join(root, f), "utf8").replace(/\r\n/g, "\n").split(/^(?=## \d+\.\d+\.\d+)/m)) {
      const m = /^## (\d+\.\d+\.\d+)[^\n]*\n([\s\S]*)$/.exec(part);
      if (m && m[2].trim()) out[m[1]] = m[2].trim();
    }
  }
  return out;
}

const fromApi = (releases) => releases
  .filter((r) => !r.draft && !r.prerelease)
  .map((r) => ({ version: /\d+\.\d+\.\d+/.exec(r.tag_name || r.name || "")?.[0], date: r.published_at || null, text: String(r.body || "").replace(/\r\n/g, "\n").trim() }))
  .filter((r) => r.version);

function merge(releases, local) {
  const list = releases.map((r) => ({ ...r, text: r.text || local[r.version] || "" }));
  // Sin ningún release a la mano, se muestra al menos lo que trae el launcher
  if (!list.length) for (const [version, text] of Object.entries(local)) list.push({ version, date: null, text });
  return list.sort((a, b) => cmp(b.version, a.version));
}

let pending = null;
async function load(fetchFn = fetch) {
  const cache = store.readJson(CACHE, null);
  if (cache && Date.now() - cache.at < FRESH_MS) return { list: merge(cache.releases, bundled()), offline: false };
  let releases = cache?.releases || [], offline = false;
  try {
    const repo = cfg.launcherRepo || "Jotamer/3AM_Launcher";
    const r = await fetchFn(`https://api.github.com/repos/${repo}/releases?per_page=100`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "3am-launcher", ...(cache?.etag ? { "If-None-Match": cache.etag } : {}) },
      signal: AbortSignal.timeout(15000),
    });
    if (r.status !== 304) {
      if (!r.ok) throw new Error(`GitHub respondió ${r.status}`);
      releases = fromApi(await r.json());
    }
    store.writeJson(CACHE, { at: Date.now(), etag: r.headers.get("etag") || cache?.etag || null, releases });
  } catch (e) {
    console.warn("[Cambios]", e.message);
    offline = true;
  }
  return { list: merge(releases, bundled()), offline };
}

// Varias pantallas pueden pedirlo a la vez: se hace una sola consulta
const releases = () => (pending = pending || load().finally(() => (pending = null)));

module.exports = { releases, load, bundled, fromApi, merge };
