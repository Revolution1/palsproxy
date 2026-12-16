import { describeDevice } from "../services/sessions.ts";
import { SessionService } from "../services/sessions.ts";
import { businessPrincipal } from "./business.ts";
import { Hono, type Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { bodyLimit } from "hono/body-limit";
import {
  revokeOtherSessionsInputSchema,
  passwordLoginSchema,
  passwordSetSchema,
  bootstrapPasswordSchema,
  githubStartSchema,
  invitationInspectSchema,
  validationIssues,
  type ResponseSchema,
} from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import { AuthService, publicSession } from "../services/auth.ts";
import { GithubService } from "../services/github.ts";
import { GithubAdapter } from "../adapters/github.ts";
import { AppError } from "../services/errors.ts";
import { appOrigin } from "../auth/config.ts";
type C = Context<AppEnv>;
function cookieName(c: C, kind = "session") {
  return (
    (appOrigin(c.env, c.req.url).startsWith("https:") ? "__Host-" : "") +
    "palsproxy_" +
    kind
  );
}
function cookieOptions(c: C, maxAge: number) {
  return {
    httpOnly: true,
    secure: appOrigin(c.env, c.req.url).startsWith("https:"),
    sameSite: "Lax" as const,
    path: "/",
    maxAge,
  };
}
function token(c: C) {
  return getCookie(c, cookieName(c));
}
async function body<T>(c: C, schema: ResponseSchema<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new AppError("invalid_input", 400, "请求需要有效 JSON。");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success)
    throw new AppError(
      "invalid_input",
      400,
      "请检查填写的内容。",
      false,
      validationIssues(parsed.error.issues),
    );
  return parsed.data;
}
function github(c: C, auth: AuthService) {
  return new GithubService(
    auth,
    new GithubAdapter(
      c.env.GITHUB_CLIENT_ID!,
      c.env.GITHUB_CLIENT_SECRET!,
      appOrigin(c.env, c.req.url),
    ),
  );
}
export const authRoutes = new Hono<AppEnv>();
authRoutes.use("*", async (c, next) => {
  appOrigin(c.env, c.req.url);
  if (c.req.method !== "GET") {
    if (c.req.header("Origin") !== appOrigin(c.env, c.req.url))
      throw new AppError("origin_not_allowed", 403, "请从当前实例发起请求。");
    if (
      !c.req
        .header("Content-Type")
        ?.toLowerCase()
        .startsWith("application/json")
    )
      throw new AppError("invalid_input", 400, "请求需要 JSON 格式。");
  }
  await next();
});
authRoutes.use(
  "*",
  bodyLimit({
    maxSize: 4096,
    onError: () => {
      throw new AppError("request_too_large", 413, "请求超过 4 KB。");
    },
  }),
);
authRoutes.get("/auth/bootstrap", async (c) => {
  c.header("Cache-Control", "private, no-store");
  return c.json(
    await AuthService.workspaceStartup(c.env, token(c), c.get("requestId")),
  );
});
authRoutes.get("/auth/methods", async (c) =>
  c.json(await (await AuthService.create(c.env, c.get("requestId"))).methods()),
);
authRoutes.get("/auth/sessions", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const { cursor, ...other } = c.req.query();
  if (Object.keys(other).length)
    throw new AppError("invalid_input", 400, "会话查询参数无效。");
  return c.json(
    await new SessionService(c.env, await businessPrincipal(c)).list(cursor),
  );
});
authRoutes.post("/auth/sessions/revoke-others", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const p = await businessPrincipal(c);
  await body(c, revokeOtherSessionsInputSchema);
  return c.json(
    await new SessionService(c.env, p).revokeOthers(
      c.req.header("Idempotency-Key"),
    ),
  );
});
authRoutes.get("/auth/session", async (c) => {
  const auth = await AuthService.create(c.env, c.get("requestId")),
    s = await auth.session(token(c));
  return c.json({ session: s ? publicSession(s) : null });
});
authRoutes.post("/auth/invitations/inspect", async (c) => {
  const input = await body(c, invitationInspectSchema);
  const auth = await AuthService.create(c.env, c.get("requestId"));
  await auth.rate(c.req.header("CF-Connecting-IP") ?? "unknown");
  return c.json(await auth.inspectInvitation(input.invitation));
});
authRoutes.post("/auth/password/login", async (c) => {
  const auth = await AuthService.create(c.env, c.get("requestId"));
  auth.requirePassword();
  const input = await body(c, passwordLoginSchema);
  await auth.rate(c.req.header("CF-Connecting-IP") ?? "unknown", input.email);
  const raw = await auth.login(
    input.email,
    input.password,
    describeDevice(c.req.header("User-Agent")),
  );
  setCookie(
    c,
    cookieName(c),
    raw,
    cookieOptions(c, auth.policy.session_days * 86400),
  );
  return c.json({ ok: true });
});
authRoutes.post("/auth/password/bootstrap", async (c) => {
  const auth = await AuthService.create(c.env, c.get("requestId"));
  auth.requirePassword();
  await auth.rate(c.req.header("CF-Connecting-IP") ?? "unknown", "bootstrap");
  const input = await body(c, bootstrapPasswordSchema);
  const raw = await auth.bootstrap(
    input.email,
    input.password,
    input.setup_secret,
    describeDevice(c.req.header("User-Agent")),
  );
  setCookie(
    c,
    cookieName(c),
    raw,
    cookieOptions(c, auth.policy.session_days * 86400),
  );
  return c.json({ ok: true });
});
authRoutes.post("/auth/password", async (c) => {
  const auth = await AuthService.create(c.env, c.get("requestId"));
  auth.requirePassword();
  const session = await auth.requireSession(token(c));
  await auth.rate(
    c.req.header("CF-Connecting-IP") ?? "unknown",
    session.normalized_email,
  );
  const input = await body(c, passwordSetSchema);
  await auth.changePassword(token(c), input.password, input.current_password);
  if (session.method === "password")
    deleteCookie(c, cookieName(c), cookieOptions(c, 0));
  return c.json({ ok: true });
});
authRoutes.post("/auth/logout", async (c) => {
  const auth = await AuthService.create(c.env, c.get("requestId"));
  await auth.logout(token(c));
  deleteCookie(c, cookieName(c), cookieOptions(c, 0));
  return c.json({ ok: true });
});
authRoutes.post("/auth/github/start", async (c) => {
  const auth = await AuthService.create(c.env, c.get("requestId"));
  auth.requireGithub();
  await auth.rate(c.req.header("CF-Connecting-IP") ?? "unknown");
  const input = await body(c, githubStartSchema);
  const flow = await github(c, auth).start(input, token(c));
  setCookie(
    c,
    cookieName(c, "oauth"),
    (input.reauthenticate ? input.reauthenticate + "." : "") +
      flow.state +
      "." +
      flow.verifier,
    cookieOptions(c, 600),
  );
  return c.json({ authorization_url: flow.url });
});
authRoutes.get("/auth/github/callback", async (c) => {
  const stateCookie = getCookie(c, cookieName(c, "oauth"));
  const intent = stateCookie?.startsWith("api_key.")
    ? "api_key"
    : stateCookie?.startsWith("account.")
      ? "account"
      : null;
  const returnTo =
    appOrigin(c.env, c.req.url) +
    (intent === "api_key"
      ? "/#/automation?keyAuth="
      : "/#/settings/account?verification=");
  deleteCookie(c, cookieName(c, "oauth"), cookieOptions(c, 0));
  try {
    const auth = await AuthService.create(c.env, c.get("requestId"));
    const raw = await github(c, auth).finish(
      new URL(c.req.url),
      intent ? stateCookie?.slice(intent.length + 1) : stateCookie,
      intent ? { session: token(c), intent } : undefined,
      describeDevice(c.req.header("User-Agent")),
    );
    setCookie(
      c,
      cookieName(c),
      raw,
      cookieOptions(c, auth.policy.session_days * 86400),
    );
    return c.redirect(
      intent ? returnTo + "ok" : appOrigin(c.env, c.req.url) + "/",
      303,
    );
  } catch (e) {
    const code = e instanceof AppError ? e.code : "github_login_failed";
    if (intent)
      return c.redirect(
        returnTo + (code === "identity_binding_failed" ? "mismatch" : "failed"),
        303,
      );
    return c.redirect(
      appOrigin(c.env, c.req.url) + "/#login_error=" + encodeURIComponent(code),
      303,
    );
  }
});
