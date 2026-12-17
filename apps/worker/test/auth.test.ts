import { createTestWorker } from "./fixtures/miniflare.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import type { D1Database } from "@cloudflare/workers-types";
import app from "../src/index.ts";
import type { Bindings } from "../src/types.ts";
import { AuthService, nowSeconds } from "../src/services/auth.ts";
import { GithubService } from "../src/services/github.ts";
import { GithubAdapter } from "../src/adapters/github.ts";
import { bootstrapSchema as startupSchema, sessionResponseSchema, authMethodsSchema } from "@palsproxy/contracts";
const origin = "https://palsproxy.example.test";
const secret = "synthetic-setup-secret-for-isolated-tests-only";
const email = "owner@example.invalid",
  password = "a-long-synthetic-password-1";
async function fixture(t: TestContext) {
  const mf = createTestWorker({
    modules: true,
    script: 'export default {fetch(){return new Response("test")}}',
    compatibilityDate: "2026-08-06",
    d1Databases: { DB: "auth-test" },
  });
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  const directory = new URL(
    "../../../packages/database/migrations/",
    import.meta.url,
  );
  for (const name of (await readdir(directory))
    .filter((n) => n.endsWith(".sql"))
    .sort())
    for (const stmt of migrationStatements(
      await readFile(new URL(name, directory), "utf8"),
    ))
      await db.prepare(stmt).run();
  const env: Bindings = {
    DB: db as unknown as D1Database,
    APP_ORIGIN: origin,
    DATA_ENCRYPTION_KEY: "ab".repeat(32),
    SETUP_SECRET: secret,
    AUTH_EMAIL_PASSWORD_ENABLED: "true",
    AUTH_GITHUB_ENABLED: "true",
    GITHUB_CLIENT_ID: "test-client",
    GITHUB_CLIENT_SECRET: "test-secret",
  };
  const request = (
    path: string,
    body?: unknown,
    cookie?: string,
    headers: Record<string, string> = {},
  ) =>
    app.request(
      origin + "/api/v1" + path,
      {
        method: body === undefined ? "GET" : "POST",
        headers: {
          "Idempotency-Key": crypto.randomUUID(),
          Origin: origin,
          "Content-Type": "application/json",
          ...(cookie ? { Cookie: cookie } : {}),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      env,
    );
  const setup = await request(
    "/setup",
    { siteName: "Test Circle", ownerName: "Owner", ownerEmail: email },
    undefined,
    {
      Authorization: "Bearer " + secret,
      "Idempotency-Key": "auth-setup-request-0001",
    },
  );
  assert.equal(setup.status, 201);
  const bootstrap = () =>
    request("/auth/password/bootstrap", {
      email,
      password,
      setup_secret: secret,
    });
  return { db, env, request, bootstrap };
}
function cookie(response: Response) {
  const value = response.headers.get("set-cookie");
  assert.ok(value);
  return value.split(";")[0];
}
const session = async (f: Awaited<ReturnType<typeof fixture>>, c: string) =>
  sessionResponseSchema.parse(
    await (await f.request("/auth/session", undefined, c)).json(),
  ).session;
test("workspace startup shares the active policy and rejects revoked sessions", async t => {
  const f = await fixture(t);
  const read = async (c?: string) => {
    const response = await f.request("/auth/bootstrap", undefined, c);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return startupSchema.parse(await response.json());
  };
  const guest = await read();
  assert.equal(guest.session, null);
  assert.equal(guest.status.site_name, "Test Circle");
  assert.equal(guest.methods?.owner_binding_required, true);
  const c = cookie(await f.bootstrap());
  const signedIn = await read(c);
  assert.equal(signedIn.session?.member.email, email);
  assert.equal(signedIn.methods?.owner_binding_required, false);
  await f.request("/auth/logout", {}, c);
  assert.equal((await read(c)).session, null);
});
test("password default/explicit false is enforced on the API; invalid config fails closed", async (t) => {
  const f = await fixture(t);
  delete f.env.AUTH_EMAIL_PASSWORD_ENABLED;
  const methods = await f.request("/auth/methods");
  const data = authMethodsSchema.parse(await methods.json());
  assert.equal(data.password.enabled, false);
  assert.equal((await f.bootstrap()).status, 403);
  assert.equal(
    (await f.request("/auth/password/login", { email, password })).status,
    403,
  );
  assert.equal((await f.request("/auth/password", { password })).status, 403);
  f.env.AUTH_EMAIL_PASSWORD_ENABLED = "false";
  assert.equal((await f.bootstrap()).status, 403);
  f.env.AUTH_EMAIL_PASSWORD_ENABLED = "yes";
  assert.equal((await f.request("/auth/methods")).status, 503);
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) n FROM password_credentials")
      .first<{ n: number }>())!.n,
    0,
  );
});
test("owner bootstrap requires deployment secret; hashed credentials, secure cookie and logout work", async (t) => {
  const f = await fixture(t);
  assert.equal(
    (
      await f.request("/auth/password/bootstrap", {
        email,
        password,
        setup_secret: "x".repeat(32),
      })
    ).status,
    401,
  );
  const response = await f.bootstrap();
  assert.equal(response.status, 200);
  const c = cookie(response);
  assert.match(response.headers.get("set-cookie")!, /HttpOnly/);
  assert.match(response.headers.get("set-cookie")!, /Secure/);
  assert.match(response.headers.get("set-cookie")!, /SameSite=Lax/);
  assert.match(c, /^__Host-palsproxy_session=/);
  const s = await session(f, c);
  assert.equal(s!.member.email, email);
  assert.equal(s!.member.email_verified, false);
  assert.equal(s!.member.role, "owner");
  const record = await f.db
    .prepare("SELECT password_hash FROM password_credentials")
    .first<{ password_hash: string }>();
  assert.match(record!.password_hash, /^scrypt-v1\$/);
  assert.ok(!record!.password_hash.includes(password));
  const persisted = await f.db
    .prepare("SELECT token_hash FROM sessions")
    .first<{ token_hash: string }>();
  assert.notEqual(persisted!.token_hash, c.split("=")[1]);
  assert.equal((await f.bootstrap()).status, 409);
  assert.equal((await f.request("/auth/logout", {}, c)).status, 200);
  assert.equal(await session(f, c), null);
});
test("login rejects wrong credentials, cross-origin requests, unverified input and excessive attempts", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.bootstrap()).status, 200);
  const wrong = await f.request("/auth/password/login", {
      email,
      password: "wrong",
    }),
    unknown = await f.request("/auth/password/login", {
      email: "nobody@example.invalid",
      password: "wrong",
    });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.deepEqual((await wrong.json()).error, (await unknown.json()).error);
  assert.equal(
    (
      await f.request("/auth/password/login", { email, password }, undefined, {
        Origin: "https://evil.invalid",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await f.request("/auth/password/login", { email, password }, undefined, {
        Origin: "",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await f.request("/auth/password/login", {
        email,
        password,
        role: "owner",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await f.request("/auth/password/login", {
        email,
        password: "x".repeat(5000),
      })
    ).status,
    413,
  );
  const auth = await AuthService.create(f.env);
  for (let i = 0; i < 10; i++)
    await auth.repo.limit("bounded-test", nowSeconds(), 60, 10);
  await assert.rejects(
    () => auth.repo.limit("bounded-test", nowSeconds(), 60, 10),
    { code: "rate_limited" },
  );
  const good = await f.request("/auth/password/login", {
    email: email.toUpperCase(),
    password,
  });
  assert.equal(good.status, 200);
});
test("disable and re-enable cannot revive password sessions or revert policy via an older deployment", async (t) => {
  const f = await fixture(t),
    c = cookie(await f.bootstrap());
  const auth = await AuthService.create(f.env);
  const owner = (await session(f, c))!.member.id;
  const githubToken = await auth.issue(owner, "github", 0);
  const githubCookie = "__Host-palsproxy_session=" + githubToken;
  f.env.AUTH_EMAIL_PASSWORD_ENABLED = "false";
  f.env.AUTH_CONFIG_REVISION = "2";
  assert.equal(
    (await f.request("/auth/password/login", { email, password })).status,
    403,
  );
  // Never read the old password session while disabled: the policy epoch must still kill it.
  assert.ok(await session(f, githubCookie));
  f.env.AUTH_EMAIL_PASSWORD_ENABLED = "true";
  f.env.AUTH_CONFIG_REVISION = "3";
  assert.equal(await session(f, c), null);
  assert.ok(await session(f, githubCookie));
  assert.equal(
    (await f.request("/auth/password/login", { email, password })).status,
    200,
  );
  f.env.AUTH_CONFIG_REVISION = "1";
  assert.equal((await f.request("/auth/methods")).status, 503);
});
test("a skipped disabled deployment cannot revive an older password session", async (t) => {
  const f = await fixture(t),
    c = cookie(await f.bootstrap());
  // Revision 2 was disabled without handling requests. Re-enabled revision 3 must still revoke.
  f.env.AUTH_CONFIG_REVISION = "3";
  assert.equal(await session(f, c), null);
  assert.equal(
    (await f.request("/auth/password/login", { email, password })).status,
    200,
  );
});
test("password change needs current credentials; revoked and suspended sessions stay unusable", async (t) => {
  const f = await fixture(t),
    c = cookie(await f.bootstrap());
  assert.equal(
    (
      await f.request(
        "/auth/password",
        { password: "new-synthetic-password-2", current_password: "wrong" },
        c,
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await f.request(
        "/auth/password",
        { password: "new-synthetic-password-2", current_password: password },
        c,
      )
    ).status,
    200,
  );
  assert.equal(await session(f, c), null);
  assert.equal(
    (await f.request("/auth/password/login", { email, password })).status,
    401,
  );
  const fresh = cookie(
    await f.request("/auth/password/login", {
      email,
      password: "new-synthetic-password-2",
    }),
  );
  const member = (await session(f, fresh))!.member.id;
  await f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(member)
    .run();
  assert.equal(await session(f, fresh), null);
  await f.db
    .prepare("UPDATE members SET status='active' WHERE id=?")
    .bind(member)
    .run();
  assert.equal(await session(f, fresh), null);
});
function adapter(id: number, userEmail: string) {
  const calls: string[] = [];
  const fake: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push(url);
    if (url === "https://github.com/login/oauth/access_token") {
      assert.match(String(init?.body), /code_verifier=/);
      return Response.json({
        access_token: "fixture-provider-token",
        token_type: "bearer",
        scope: "user:email",
      });
    }
    if (url === "https://api.github.com/user")
      return Response.json({ id, login: "test-user-" + id });
    if (url === "https://api.github.com/user/emails")
      return Response.json([
        { email: userEmail, verified: true, primary: true },
      ]);
    throw new Error("Unexpected provider URL");
  };
  return {
    adapter: new GithubAdapter("test-client", "test-secret", origin, fake),
    calls,
  };
}
function callback(state: string) {
  return new URL(
    origin +
      "/api/v1/auth/github/callback?iss=https%3A%2F%2Fgithub.com%2Flogin%2Foauth&code=fixture-code&state=" +
      state,
  );
}
test("GitHub state, PKCE, one-use flow and explicit owner binding are validated with a provider fixture", async (t) => {
  const f = await fixture(t),
    a = adapter(101, email),
    auth = await AuthService.create(f.env),
    flow = new GithubService(auth, a.adapter);
  const start = await flow.start({ setup_secret: secret }),
    url = new URL(start.url);
  assert.equal(url.searchParams.get("scope"), "user:email");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.ok(url.searchParams.get("code_challenge"));
  await assert.rejects(
    () => flow.finish(callback("wrong"), start.state + "." + start.verifier),
    { code: "oauth_invalid" },
  );
  const token = await flow.finish(
    callback(start.state),
    start.state + "." + start.verifier,
  );
  const s = await auth.session(token);
  assert.equal(s!.role, "owner");
  assert.equal(s!.email_verified, 1);
  assert.equal(a.calls.length, 3);
  const verify = async (service: GithubService, session = token) => {
    const v = await service.start({ reauthenticate: "api_key" }, token);
    return service.finish(callback(v.state), v.state + "." + v.verifier, {session, intent: "api_key"});
  };
  await assert.rejects(() => verify(flow, "other"), {code:"oauth_invalid"});
  await assert.rejects(() => verify(new GithubService(auth, adapter(999, email).adapter)), {code:"identity_binding_failed"});
  const refreshed = await verify(flow);
  assert.equal((await auth.requireSession(refreshed)).id, s!.id);
  assert.equal(await auth.session(token), null);
  const swapped = await flow.start({ reauthenticate: "account" }, refreshed);
  await assert.rejects(
    flow.finish(callback(swapped.state), swapped.state + "." + swapped.verifier, {
      session: refreshed, intent: "api_key",
    }),
    { code: "oauth_invalid" },
  );
  const account = await flow.start({ reauthenticate: "account" }, refreshed);
  const renewed = await flow.finish(
    callback(account.state), account.state + "." + account.verifier,
    { session: refreshed, intent: "account" }, "Safari · iOS",
  );
  assert.equal((await auth.requireSession(renewed)).id, s!.id);
  assert.equal(await auth.session(refreshed), null);
  await assert.rejects(
    () =>
      flow.finish(callback(start.state), start.state + "." + start.verifier),
    { code: "oauth_invalid" },
  );
  const wrong = await fixture(t),
    wrongFlow = new GithubService(
      await AuthService.create(wrong.env),
      adapter(202, "other@example.invalid").adapter,
    ),
    bad = await wrongFlow.start({ setup_secret: secret });
  await assert.rejects(
    () => wrongFlow.finish(callback(bad.state), bad.state + "." + bad.verifier),
    { code: "identity_binding_failed" },
  );
  assert.equal(
    (await wrong.db
      .prepare("SELECT status FROM members WHERE role='owner'")
      .first<{ status: string }>())!.status,
    "pending_verification",
  );
});
test("invites have role checks and one-use atomic consumption, with no email-based account takeover", async (t) => {
  const f = await fixture(t),
    ownerCookie = cookie(await f.bootstrap()),
    auth = await AuthService.create(f.env);
  assert.equal((await f.request("/invitations", {})).status, 401);
  const created = await f.request("/invitations", {}, ownerCookie);
  assert.equal(created.status, 201);
  const body = await created.json(),
    raw = new URLSearchParams(
      new URL(body.url).hash.replace(/^#(?:\/join\?)?/, ""),
    ).get("invite")!;
  const flows = [
    new GithubService(auth, adapter(301, "one@example.invalid").adapter),
    new GithubService(auth, adapter(302, "two@example.invalid").adapter),
  ];
  const starts = await Promise.all(
    flows.map((flow) => flow.start({ invitation: raw })),
  );
  const results = await Promise.allSettled(
    flows.map((flow, i) =>
      flow.finish(
        callback(starts[i].state),
        starts[i].state + "." + starts[i].verifier,
      ),
    ),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const success = results.find(
    (r) => r.status === "fulfilled",
  ) as PromiseFulfilledResult<string>;
  assert.equal((await auth.session(success.value))!.role, "member");
  assert.equal(
    (
      await f.request(
        "/invitations",
        {},
        "__Host-palsproxy_session=" + success.value,
      )
    ).status,
    403,
  );
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) n FROM members")
      .first<{ n: number }>())!.n,
    2,
  );
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) n FROM auth_transaction_guards")
      .first<{ n: number }>())!.n,
    0,
  );
  const second = await (
      await f.request("/invitations", {}, ownerCookie)
    ).json(),
    secondRaw = new URLSearchParams(
      new URL(second.url).hash.replace(/^#(?:\/join\?)?/, ""),
    ).get("invite")!;
  const takeover = new GithubService(auth, adapter(999, email).adapter),
    s = await takeover.start({ invitation: secondRaw });
  await assert.rejects(
    () => takeover.finish(callback(s.state), s.state + "." + s.verifier),
    { code: "identity_binding_failed" },
  );
  const invitation = await f.db
    .prepare("SELECT consumed_at FROM invitations WHERE id=?")
    .bind(second.id)
    .first<{ consumed_at: number | null }>();
  assert.equal(invitation!.consumed_at, null);
});
test("OAuth browser endpoints bind the flow cookie and fail safely without configured providers", async (t) => {
  const f = await fixture(t);
  const start = await f.request("/auth/github/start", { setup_secret: secret });
  assert.equal(start.status, 200);
  assert.match(start.headers.get("set-cookie")!, /HttpOnly/);
  const url = new URL((await start.json()).authorization_url);
  const response = await app.request(
    origin +
      "/api/v1/auth/github/callback?state=" +
      url.searchParams.get("state") +
      "&code=fake",
    {},
    f.env,
  );
  assert.equal(response.status, 303);
  assert.match(
    response.headers.get("location")!,
    /#login_error=oauth_invalid$/,
  );
  delete f.env.GITHUB_CLIENT_SECRET;
  assert.equal((await f.request("/auth/github/start", {})).status, 503);
});
