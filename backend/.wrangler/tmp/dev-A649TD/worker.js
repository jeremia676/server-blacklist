var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
var REPO = "jeremia676/server-blacklist";
var BRANCH = "main";
var LIMIT = 10;
var ADDRESS = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
var CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Owner-Token",
  "Access-Control-Max-Age": "86400"
};
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}
__name(json, "json");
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
__name(normalize, "normalize");
function covered(host, domain) {
  return host === domain || host.endsWith(`.${domain}`);
}
__name(covered, "covered");
function today() {
  return (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
}
__name(today, "today");
function ghHeaders(env) {
  return {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "server-blacklist-worker"
  };
}
__name(ghHeaders, "ghHeaders");
function decode(base64) {
  const binary = atob(String(base64 || "").replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
__name(decode, "decode");
function encode(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
__name(encode, "encode");
async function readList(env, file) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/contents/${file}?ref=${BRANCH}`, {
    headers: ghHeaders(env),
    cf: { cacheTtl: 0 }
  });
  if (!res.ok) throw new Error(`GitHub ${res.status} beim Lesen von ${file}`);
  const data = await res.json();
  return { list: JSON.parse(decode(data.content)), sha: data.sha };
}
__name(readList, "readList");
async function writeList(env, file, list, sha, message) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/contents/${file}`, {
    method: "PUT",
    headers: { ...ghHeaders(env), "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      content: encode(`${JSON.stringify(list, null, 2)}
`),
      sha,
      branch: BRANCH
    })
  });
  if (!res.ok) throw new Error(`GitHub ${res.status} beim Schreiben von ${file}`);
}
__name(writeList, "writeList");
async function addEntry(env, file, host, note) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { list, sha } = await readList(env, file);
    if (!Array.isArray(list.servers)) list.servers = [];
    list.servers.push({ address: host, added: today(), ...note ? { note } : {} });
    list.servers.sort((a, b) => a.address.localeCompare(b.address));
    list.updated = today();
    try {
      await writeList(env, file, list, sha, `Add ${host} \xFCber die Website`);
      return true;
    } catch (e) {
      if (attempt === 1) throw e;
    }
  }
  return false;
}
__name(addEntry, "addEntry");
async function counter(env, ip) {
  const key = `rl:${ip}:${today()}`;
  return { key, used: Number(await env.RATE.get(key) ?? 0) };
}
__name(counter, "counter");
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
__name(handleAdd, "handleAdd");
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
__name(handleWhitelist, "handleWhitelist");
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
  await writeList(env, file, list, sha, `Remove ${host} \xFCber die Website`);
  return json({ ok: true, address: host, list: body.list === "whitelist" ? "whitelist" : "blacklist" });
}
__name(handleRemove, "handleRemove");
var worker_default = {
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
  }
};

// ../../../../.npm-cache-opencode/_npx/d77349f55c2be1c0/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../../../.npm-cache-opencode/_npx/d77349f55c2be1c0/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-spIKD0/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// ../../../../.npm-cache-opencode/_npx/d77349f55c2be1c0/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-spIKD0/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=worker.js.map
