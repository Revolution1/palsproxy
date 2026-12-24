import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { once } from "node:events";
import { approvedSQL, prepareBinding } from "./web-binding.mjs";
import {
  createGrants,
  providers,
} from "../apps/worker/tools/installer-oauth.mjs";

const html =
  '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>PalsProxy</title><link rel="stylesheet" href="/wizard.css"></head><body><div id="root"></div><script type="module" src="/wizard.js"></script></body></html>';
const nonce = () => randomBytes(32).toString("hex");

export async function startWizard(options) {
  const {
    assets,
    env = process.env,
    site,
    port = 18647,
    request = fetch,
  } = options;
  if (!assets || existsSync(options.home)) throw Error();
  const modes = { adopt: providers(env, false) };
  try {
    approvedSQL(site);
    modes.install = providers(env, true);
  } catch {
    /* no approved SQL */
  }
  if (!modes.adopt && !modes.install) throw Error();
  const start = "/start/" + nonce(),
    cookie = "pp_install=" + nonce();
  let entered = false,
    busy = false,
    closing = false,
    grants,
    plan,
    mode,
    error,
    finished,
    revoked,
    link,
    stage;
  let origin;
  async function finish(status) {
    finished = status;
    if (status === "done")
      link = plan.summary.origin + (mode === "install" ? "/install/site" : "/");
    plan = undefined;
    if (grants) {
      const hadGrants = grants.connected().length > 0;
      const accepted = await grants.clear();
      revoked = status === "denied" ? false : hadGrants ? accepted : undefined;
      grants = undefined;
      if (revoked === false)
        console.warn("Check provider grants / 请在两家平台核对并撤销授权");
    }
  }
  function view() {
    const connected = grants?.connected() ?? [];
    return {
      modes: Object.keys(modes).filter((k) => modes[k]),
      mode,
      connected,
      scope: mode && modes[mode].cloudflare.scope,
      ref: connected.includes("supabase")
        ? grants.get("supabase").project_refs[0]
        : undefined,
      plan: plan && { id: plan.id, ...plan.summary },
      error,
      finished,
      revoked,
      link,
    };
  }
  async function act(body) {
    if (body.action === "view") return view();
    if (finished) throw Error();
    error = undefined;
    if (body.action === "cancel") {
      await finish("cancelled");
    } else if (
      !mode &&
      ["install", "adopt"].includes(body.action) &&
      modes[body.action]
    ) {
      mode = body.action;
      grants = createGrants(modes[mode], origin, request);
    } else if (grants && body.action === "authorize" && !plan) {
      return { redirect: await grants.start(body.provider) };
    } else if (grants && body.action === "preview" && !plan) {
      stage = "site";
      try {
        const proposal = await prepareBinding(
          { ...options, request },
          grants,
          mode === "install",
          body,
          (value) => (stage = value),
        );
        plan = { ...proposal, id: nonce() };
      } catch {
        error = stage;
      }
    } else if (plan && body.action === "edit") {
      plan = undefined;
    } else if (plan && body.action === "apply" && body.id === plan.id) {
      try {
        await plan.apply();
        await finish("done");
      } catch {
        error = stage;
        await finish("failed");
      }
    } else throw Error();
    return view();
  }

  const server = createServer(async (req, res) => {
    const send = (code, data = "", type = "text/plain") => {
      res.writeHead(code, {
        "Content-Type": type,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
      });
      res.end(data);
    };
    if (
      closing ||
      "http://" + req.headers.host !== origin ||
      !req.url.startsWith("/") ||
      req.url.startsWith("//")
    )
      return send(403);
    const back = () => {
      res.setHeader("Location", "/");
      send(303);
    };
    if (!entered && req.method === "GET" && req.url === start) {
      entered = true;
      res.setHeader(
        "Set-Cookie",
        cookie + "; HttpOnly; SameSite=Lax; Path=/; Max-Age=900",
      );
      return back();
    }
    if (!req.headers.cookie?.split("; ").includes(cookie)) return send(403);
    const get = req.method === "GET";
    if (get && req.url === "/")
      return send(200, html, "text/html; charset=utf-8");
    if (get && Object.hasOwn(assets, req.url)) {
      const [type, data] = assets[req.url];
      res.setHeader("Content-Encoding", "gzip");
      return send(200, Buffer.from(data, "base64"), type);
    }
    const callback = get && /^\/oauth\/(cloudflare|supabase)\?/.test(req.url);
    if (
      !callback &&
      (req.method !== "POST" ||
        req.url !== "/action" ||
        req.headers.origin !== origin ||
        req.headers["content-type"] !== "application/json")
    )
      return send(403);
    if (busy) return send(409);
    busy = true;
    try {
      if (callback) {
        const url = new URL(req.url, origin);
        if (grants && !plan && grants.matches(url)) {
          try {
            await grants.accept(url);
            error = undefined;
          } catch {
            error = undefined;
            await finish("denied");
          }
        }
        return back();
      }
      let data = "";
      for await (const chunk of req) {
        if (data.length + chunk.length > 16384) throw Error();
        data += chunk;
      }
      send(
        200,
        JSON.stringify(await act(JSON.parse(data))),
        "application/json",
      );
    } catch {
      send(400);
    } finally {
      busy = false;
      if (closing) void close();
    }
  });
  server.requestTimeout = 15000;
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  origin = "http://127.0.0.1:" + server.address().port;
  const closed = once(server, "close");
  const timer = setTimeout(close, 900000);
  async function close() {
    closing = true;
    if (busy || !server.listening) return;
    busy = true;
    clearTimeout(timer);
    if (!finished) await finish("cancelled");
    server.close();
  }
  return { url: origin + start, close, closed };
}

export async function runWizard(options) {
  const { url, close, closed } = await startWizard(options);
  console.log(
    "Open once on this computer / 请在本机打开一次，15 分钟有效。Ctrl+C 退出。",
    url,
  );
  process.once("SIGINT", close);
  process.once("SIGTERM", close);
  await closed;
  process.off("SIGINT", close);
  process.off("SIGTERM", close);
}
