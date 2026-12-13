import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import {
  launchBrowser,
  spaContext,
  activateWithKeyboard,
  assertAuditSurface,
} from "../fixtures/spa-browser.ts";

// The production OAuth/PKCE/cookie/binding path runs unchanged. Only GitHub's responses are synthetic.
test("invitation join handles expired links and transient preview errors, consumes once and reaches subscriptions", async (t) => {
  const origin = "https://palsproxy.example.test";
  let identity = {
    id: 12001,
    login: "joining-friend",
    email: "joining-zh@example.invalid",
  };
  let exchanges = 0;
  const f = await circleFixture(t, {
    runtime: true,
    origin,
    github: {
      GITHUB_CLIENT_ID: "synthetic-client",
      GITHUB_CLIENT_SECRET: "synthetic-secret",
    },
    outboundService: async (request: Request) => {
      const url = new URL(request.url);
      if (url.href === "https://github.com/login/oauth/access_token") {
        assert.equal(request.method, "POST");
        const input = new URLSearchParams(await request.text());
        assert.equal(input.get("client_id"), "synthetic-client");
        assert.equal(
          input.get("redirect_uri"),
          origin + "/api/v1/auth/github/callback",
        );
        assert(input.get("code_verifier")!.length >= 43);
        exchanges++;
        return Response.json({
          access_token: "synthetic-provider-token",
          token_type: "bearer",
          scope: "user:email",
        });
      }
      assert.equal(url.origin, "https://api.github.com");
      assert.equal(
        request.headers.get("Authorization"),
        "Bearer synthetic-provider-token",
      );
      if (url.pathname === "/user")
        return Response.json({ id: identity.id, login: identity.login });
      assert.equal(url.pathname, "/user/emails");
      return Response.json([
        { email: identity.email, primary: true, verified: true },
      ]);
    },
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    identity = {
      id: en ? 12002 : 12001,
      login: en ? "joining-en" : "joining-zh",
      email: en ? "joining-en@example.invalid" : "joining-zh@example.invalid",
    };
    const create = async (email: string) => {
      const r = await f.request("/invitations", "owner", "POST", { email });
      assert.equal(r.status, 201, await r.clone().text());
      return r.json();
    };
    const expired = await create("expired-" + identity.email);
    await f.db
      .prepare("UPDATE invitations SET expires_at=unixepoch()-1 WHERE id=?")
      .bind(expired.id)
      .run();
    const invitation = await create(identity.email);
    const context = await spaContext(browser, f, origin, lang);
    await context.clearCookies();
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    let authorizeCount = 0,
      callbackURL = "";
    await context.route(
      "https://github.com/login/oauth/authorize**",
      async (route: any) => {
        const url = new URL(route.request().url());
        assert.equal(url.searchParams.get("client_id"), "synthetic-client");
        assert.equal(url.searchParams.get("code_challenge_method"), "S256");
        assert(url.searchParams.get("code_challenge")!.length >= 43);
        const callback = new URL(url.searchParams.get("redirect_uri")!);
        assert.equal(callback.origin, origin);
        callback.searchParams.set("state", url.searchParams.get("state")!);
        callback.searchParams.set("code", "synthetic-authorization-code");
        callbackURL = callback.href;
        authorizeCount++;
        await route.fulfill({
          // A redirected request bypasses Playwright route handlers. Start a
          // fresh navigation so the callback goes to the local Worker.
          contentType: "text/html",
          body: `<script>location.replace(${JSON.stringify(callback.href)})</script>`,
        });
      },
    );
    await page.goto(expired.url);
    await page
      .getByRole("status")
      .filter({ hasText: en ? "This invitation has expired." : "邀请已过期。" })
      .waitFor();
    assert.equal(
      await f.db
        .prepare("SELECT consumed_at FROM invitations WHERE id=?")
        .bind(expired.id)
        .first("consumed_at"),
      null,
    );
    let fail = true;
    await page.route(
      "**/api/v1/auth/invitations/inspect",
      async (route: any) => {
        if (fail) {
          fail = false;
          return route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              request_id: crypto.randomUUID(),
              error: {
                code: "storage_unavailable",
                message: "Unavailable",
                retryable: true,
                next_action: "retry",
              },
            }),
          });
        }
        await route.fallback();
      },
    );
    await page.goto(invitation.url);
    await page.getByRole("alert").waitFor();
    await activateWithKeyboard(
      page.getByRole("button", {
        name: en ? "Check again" : "重新检查",
        exact: true,
      }),
    );
    await page
      .getByRole("status")
      .filter({ hasText: en ? "This invitation is valid." : "邀请有效" })
      .waitFor();
    assert.equal(authorizeCount, 0);
    assert.equal(
      await f.db
        .prepare("SELECT consumed_at FROM invitations WHERE id=?")
        .bind(invitation.id)
        .first("consumed_at"),
      null,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `invitation-ready-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    const previousExchanges = exchanges;
    const callbackResponse = page.waitForResponse(
      (response: any) =>
        new URL(response.url()).pathname === "/api/v1/auth/github/callback",
    );
    await activateWithKeyboard(page.getByRole("button", { name: /GitHub/ }));
    const callback = await callbackResponse;
    assert.equal(callback.status(), 303);
    // Re-enter the SPA fixture at the actual Worker redirect location.
    const destination = await callback.headerValue("location");
    assert.equal(destination, origin + "/");
    await page.goto(destination);
    await page
      .getByRole("heading", {
        name: en ? "My subscriptions" : "我的订阅",
        exact: true,
        level: 1,
      })
      .waitFor();
    assert.equal(authorizeCount, 1);
    assert.equal(exchanges, previousExchanges + 1);
    assert.equal(
      await f.db
        .prepare("SELECT count(*) AS n FROM members WHERE normalized_email=?")
        .bind(identity.email)
        .first("n"),
      1,
    );
    assert.notEqual(
      await f.db
        .prepare("SELECT consumed_at FROM invitations WHERE id=?")
        .bind(invitation.id)
        .first("consumed_at"),
      null,
    );
    const session = await page.evaluate(async () => {
      const response = await fetch("/api/v1/auth/session");
      return {
        status: response.status,
        signedIn: !!(await response.json()).session,
      };
    });
    assert.equal(session.status, 200);
    assert.equal(session.signedIn, true);
    const cookies = await context.cookies(origin);
    const replay = await f.dispatch(callbackURL, {
      method: "GET",
      headers: {
        Cookie: cookies
          .map(
            (cookie: { name: string; value: string }) =>
              cookie.name + "=" + cookie.value,
          )
          .join("; "),
      },
    });
    assert.equal(replay.status, 303);
    assert.match(replay.headers.get("location")!, /login_error=oauth_invalid/);
    assert.equal(exchanges, previousExchanges + 1);
    await context.clearCookies();
    // Reset the in-memory authenticated session before reopening a hash route.
    await page.goto("about:blank");
    await page.goto(invitation.url);
    await page
      .getByRole("status")
      .filter({
        hasText: en
          ? "This invitation has already been used."
          : "邀请已被使用。",
      })
      .waitFor();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `invitation-used-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    await assertAuditSurface(page);
    await page.close();
    await context.unrouteAll({ behavior: "wait" });
    await context.close();
  }
});
