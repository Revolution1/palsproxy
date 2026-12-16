import { activateWithKeyboard, assertAuditSurface, launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";

import { AuthService } from "../../src/services/auth.ts";

test("account lists real own sessions in both languages and refreshes after another login is revoked", async (t) => {
  const origin = "http://127.0.0.1:18859";
  const f = await circleFixture(t, { runtime: true, origin });
  const auth = await AuthService.create(f.env);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const other = await auth.issue(f.ids.alice, "github", 0);
    const context = await spaContext(browser, f, origin, lang, "alice");
    const page = await context.newPage();
    await page.goto(origin + "/#/settings/account");
    const section = page.locator("section").filter({
      has: page.getByRole("heading", {
        name: en ? "Sign-in sessions" : "登录会话",
        exact: true,
      }),
    });
    await section
      .getByText(en ? "Current session" : "当前会话", { exact: true })
      .waitFor();
    assert.equal(await section.locator("tbody tr").count(), 2);
    assert.equal((await section.innerText()).includes(other), false);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `account-sessions-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    if (
      process.env.PALSPROXY_DEMO_URL &&
      process.env.PALSPROXY_SCREENSHOT_DIR
    ) {
      const demo = await browser.newContext({ viewport: page.viewportSize() });
      const reference = await demo.newPage();
      await reference.goto(
        process.env.PALSPROXY_DEMO_URL + "/#/settings/account",
      );
      await reference
        .getByRole("heading", { name: "账户设置", exact: true })
        .waitFor();
      await activateWithKeyboard(reference.getByRole("combobox"));
      await activateWithKeyboard(
        reference.getByRole("option", { name: "成员视角", exact: true }),
      );
      await reference.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `account-demo-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
      await demo.close();
    }
    await auth.logout(other);
    await activateWithKeyboard(
      section.getByRole("button", {
        name: en ? "Refresh sessions" : "刷新会话",
        exact: true,
      }),
    );
    await page.waitForFunction(
      (label: string) => {
        const heading = [...document.querySelectorAll("h2")].find(
          (node) => node.textContent === label,
        );
        return heading?.closest("section")?.querySelectorAll("tbody tr").length === 1;
      },
      en ? "Sign-in sessions" : "登录会话",
    );
    await assertAuditSurface(page);
    await context.close();
  }
});

test("sign out others confirms, cancels and retries a lost response without revoking later sign-ins", async (t) => {
  const origin = "http://127.0.0.1:18860";
  const f = await circleFixture(t, { runtime: true, origin });
  const auth = await AuthService.create(f.env);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const other = await auth.issue(f.ids.alice, "github", 0);
    const context = await spaContext(browser, f, origin, lang, "alice");
    const page = await context.newPage();
    await page.goto(origin + "/#/settings/account");
    const button = page.getByRole("button", {
      name: en ? "Sign out other sessions" : "退出其他会话",
      exact: true,
    });
    await activateWithKeyboard(button);
    const dialog = page.getByRole("alertdialog");
    await activateWithKeyboard(
      dialog.getByRole("button", { name: en ? "Cancel" : "取消", exact: true }),
    );
    assert.ok(await auth.session(other));
    await activateWithKeyboard(button);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `account-revoke-confirm-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    const keys: string[] = [];
    let lost = false;
    await context.route(
      origin + "/api/v1/auth/sessions/revoke-others",
      async (route: any) => {
        const req = route.request();
        const headers = await req.allHeaders();
        keys.push(headers["idempotency-key"]);
        const response = await f.dispatch(req.url(), {
          method: req.method(),
          headers,
          body: req.postData(),
        });
        if (!lost) {
          lost = true;
          assert.equal(response.status, 200);
          await route.abort("failed");
        } else
          await route.fulfill({
            status: response.status,
            headers: Object.fromEntries(response.headers),
            body: Buffer.from(await response.arrayBuffer()),
          });
      },
    );
    const confirm = dialog.getByRole("button", {
      name: en ? "Sign out other sessions" : "退出其他会话",
      exact: true,
    });
    await activateWithKeyboard(confirm);
    await dialog.getByRole("alert").waitFor();
    assert.equal(await auth.session(other), null);
    const newer = await auth.issue(f.ids.alice, "github", 0);
    await activateWithKeyboard(confirm);
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(keys, [keys[0], keys[0]]);
    assert.ok(await auth.session(newer));
    await page
      .getByRole("status")
      .filter({ hasText: en ? "Other sessions signed out" : "已退出" })
      .waitFor();
    assert.equal((await f.request("/auth/sessions", "alice")).status, 200);
    await page.evaluate(() => window.scrollTo(0, 0));
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `account-revoke-result-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
      false,
    );
    await auth.logout(newer);
    await assertAuditSurface(page);
    await context.close();
  }
});

test("an older login can recover through normal password sign-in before revoking other sessions", async (t) => {
  const origin = "http://127.0.0.1:18861";
  const f = await circleFixture(t, { runtime: true, origin });
  const { hashPassword } = await import("../../src/auth/password.ts");
  const { digest } = await import("../../src/services/setup.ts");
  const password = "Sessions-test-only-2026!";
  await f.db
    .prepare(
      "INSERT INTO password_credentials(member_id,password_hash,version,changed_at) VALUES(?,?,1,1)",
    )
    .bind(f.ids.alice, await hashPassword(password))
    .run();
  await f.db
    .prepare("UPDATE sessions SET created_at=? WHERE token_hash=?")
    .bind(
      Math.floor(Date.now() / 1000) - 601,
      await digest(f.cookies.alice.split("=")[1]),
    )
    .run();
  const auth = await AuthService.create(f.env);
  const other = await auth.issue(f.ids.alice, "github", 0);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await spaContext(browser, f, origin, "zh-CN", "alice");
  const page = await context.newPage();
  await page.goto(origin + "/#/settings/account");
  await activateWithKeyboard(
    page.getByRole("button", { name: "退出其他会话", exact: true }),
  );
  const dialog = page.getByRole("alertdialog");
  await activateWithKeyboard(
    dialog.getByRole("button", { name: "退出其他会话", exact: true }),
  );
  await dialog.getByRole("alert").filter({ hasText: "请重新登录" }).waitFor();
  assert.ok(await auth.session(other));
  await activateWithKeyboard(
    dialog.getByRole("button", { name: "取消", exact: true }),
  );
  await activateWithKeyboard(
    page.getByRole("button", { name: "退出登录", exact: true }),
  );
  await page.locator("#login-email").fill("alice@example.invalid");
  await page.locator("#login-password").fill(password);
  await activateWithKeyboard(
    page
      .locator("form")
      .getByRole("button", { name: "使用邮箱密码登录", exact: true }),
  );
  await page.getByRole("heading", { name: "账号设置", exact: true }).waitFor();
  await activateWithKeyboard(
    page.getByRole("button", { name: "退出其他会话", exact: true }),
  );
  await activateWithKeyboard(
    dialog.getByRole("button", { name: "退出其他会话", exact: true }),
  );
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await auth.session(other), null);
  await page
    .getByRole("status")
    .filter({ hasText: "已退出 1 个其他会话" })
    .waitFor();
  await assertAuditSurface(page);
  await context.close();
});
