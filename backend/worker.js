/*
 * Backend for the server blacklist page.
 *
 * Lets anyone add a server straight from the website (no GitHub account needed), ten per day and IP,
 * and lets only the owner add entries to the whitelist. Both files live in the GitHub repository, every
 * accepted request is committed there.
 *
 * Secrets: GITHUB_TOKEN (contents:write on the repo), OWNER_TOKEN (the key the owner types into the page).
 * Binding: RATE (KV namespace for the daily counters).
 */

const REPO = "jeremia676/server-blacklist";
const BRANCH = "main";
const LIMIT = 10;
const ADDRESS = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Owner-Token",
  "Access-Control-Max-Age": "86400",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/* Only the domain matters: lowercase, no scheme, no path, no port. */
function normalize(value) {
  let v = String(value || "").trim().toLowerCase();
  const scheme = v.indexOf("://");
  if (scheme >= 0) v = v.slice(scheme + 3);
  const slash = v.indexOf("/");
  if (slash >= 0) v = v.slice(0, slash);
  if (v.endsWith(".")) v = v.slice(0, -1);
  const colon = v.lastIndexOf(":");
  if (colon > 0 && /^\d+$/.test(v.slice(colon + 1))) v = v.slice(0, colon);
  return v;
}

function covered(host, domain) {
  return host === domain || host.endsWith(`.${domain}`);
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function ghHeaders(env) {
  return {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "server-blacklist-worker",
  };
}

function decode(base64) {
  const binary = atob(String(base64 || "").replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function encode(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function readList(env, file) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/contents/${file}?ref=${BRANCH}`, {
    headers: ghHeaders(env),
    cf: { cacheTtl: 0 },
  });
  if (!res.ok) throw new Error(`GitHub ${res.status} beim Lesen von ${file}`);

  const data = await res.json();
  return { list: JSON.parse(decode(data.content)), sha: data.sha };
}

async function writeList(env, file, list, sha, message) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/contents/${file}`, {
    method: "PUT",
    headers: { ...ghHeaders(env), "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      content: encode(`${JSON.stringify(list, null, 2)}\n`),
      sha,
      branch: BRANCH,
    }),
  });

  if (!res.ok) throw new Error(`GitHub ${res.status} beim Schreiben von ${file}`);
}

/* Adds an entry, retrying once when somebody else committed in the meantime. */
async function addEntry(env, file, host, note) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { list, sha } = await readList(env, file);
    if (!Array.isArray(list.servers)) list.servers = [];

    list.servers.push({ address: host, added: today(), ...(note ? { note } : {}) });
    list.servers.sort((a, b) => a.address.localeCompare(b.address));
    list.updated = today();

    try {
      await writeList(env, file, list, sha, `Add ${host} über die Website`);
      return true;
    } catch (e) {
      if (attempt === 1) throw e;
    }
  }

  return false;
}

async function counter(env, ip) {
  const key = `rl:${ip}:${today()}`;
  return { key, used: Number((await env.RATE.get(key)) ?? 0) };
}

async function handleAdd(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const body = await request.json().catch(() => ({}));
  const host = normalize(body.address);

  if (!ADDRESS.test(host)) return json({ ok: false, error: "format" }, 400);

  const { key, used } = await counter(env, ip);
  if (used >= LIMIT) return json({ ok: false, error: "limit", used, limit: LIMIT, remaining: 0 }, 429);

  const white = await readList(env, "whitelist.json").catch(() => ({ list: { servers: [] } }));
  const whiteHosts = (white.list.servers || []).map((s) => normalize(s.address));
  if (whiteHosts.some((domain) => covered(host, domain) || covered(domain, host)))
    return json({ ok: false, error: "whitelist", used, limit: LIMIT, remaining: LIMIT - used }, 409);

  const black = await readList(env, "blacklist.json");
  const existing = (black.list.servers || []).map((s) => normalize(s.address));
  if (existing.some((domain) => covered(host, domain) || covered(domain, host)))
    return json({ ok: true, already: true, used, limit: LIMIT, remaining: LIMIT - used });

  await addEntry(env, "blacklist.json", host, body.note);

  const next = used + 1;
  await env.RATE.put(key, String(next), { expirationTtl: 2 * 24 * 60 * 60 });

  return json({ ok: true, address: host, used: next, limit: LIMIT, remaining: Math.max(0, LIMIT - next) });
}

async function handleWhitelist(request, env) {
  const token = request.headers.get("X-Owner-Token") || "";
  if (!env.OWNER_TOKEN || token !== env.OWNER_TOKEN) return json({ ok: false, error: "owner" }, 401);

  const body = await request.json().catch(() => ({}));
  const host = normalize(body.address);
  if (!ADDRESS.test(host)) return json({ ok: false, error: "format" }, 400);

  const black = await readList(env, "blacklist.json").catch(() => ({ list: { servers: [] } }));
  const blackHosts = (black.list.servers || []).map((s) => normalize(s.address));
  if (blackHosts.some((domain) => covered(host, domain) || covered(domain, host)))
    return json({ ok: false, error: "conflict", address: host }, 409);

  const white = await readList(env, "whitelist.json");
  if ((white.list.servers || []).some((s) => covered(host, normalize(s.address))))
    return json({ ok: true, already: true, address: host });

  await addEntry(env, "whitelist.json", host, body.note);
  return json({ ok: true, address: host });
}

async function handleRemove(request, env) {
  const token = request.headers.get("X-Owner-Token") || "";
  if (!env.OWNER_TOKEN || token !== env.OWNER_TOKEN) return json({ ok: false, error: "owner" }, 401);

  const body = await request.json().catch(() => ({}));
  const host = normalize(body.address);
  const file = body.list === "whitelist" ? "whitelist.json" : "blacklist.json";

  const { list, sha } = await readList(env, file);
  const before = (list.servers || []).length;
  list.servers = (list.servers || []).filter((s) => normalize(s.address) !== host);
  list.updated = today();

  if (list.servers.length === before) return json({ ok: false, error: "missing", address: host }, 404);

  await writeList(env, file, list, sha, `Remove ${host} über die Website`);
  return json({ ok: true, address: host, list: body.list === "whitelist" ? "whitelist" : "blacklist" });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    const { pathname } = new URL(request.url);
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";

    try {
      if (pathname === "/" || pathname === "/status") {
        const { used } = await counter(env, ip);
        return json({ ok: true, limit: LIMIT, used, remaining: Math.max(0, LIMIT - used) });
      }

      if (request.method !== "POST") return json({ ok: false, error: "method" }, 405);

      if (pathname === "/add") return await handleAdd(request, env);
      if (pathname === "/whitelist") return await handleWhitelist(request, env);
      if (pathname === "/remove") return await handleRemove(request, env);

      return json({ ok: false, error: "notfound" }, 404);
    } catch (e) {
      return json({ ok: false, error: "server", detail: String(e.message || e) }, 500);
    }
  },
};
