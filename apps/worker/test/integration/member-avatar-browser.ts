import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("account profile, GitHub avatar, fallback, reauthentication and session refresh", async (t) => {
  const origin = "http://127.0.0.1:18844";
  const f = await circleFixture(t, { runtime: true, origin });
  await f.db
    .prepare("INSERT INTO member_identities VALUES('github','12345',?)")
    .bind(f.ids.alice)
    .run();
  await f.db
    .prepare("UPDATE sessions SET device='Chrome · macOS' WHERE member_id=?")
    .bind(f.ids.alice)
    .run();
  await f.db
    .prepare(
      "UPDATE members SET email_verified=1,display_name='Alice Chen',bio='Design · Engineering' WHERE id=?",
    )
    .bind(f.ids.alice)
    .run();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    await f.auth.issue(f.ids.alice, "github", 0, "Safari · iOS");
    const context = await spaContext(browser, f, origin, lang);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const shot = async (name: string, fullPage = true) => {
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            "account-" + lang + "-" + name + ".png",
          ),
          fullPage,
          animations: "disabled",
        });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    };
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    let failed = false,
      avatarRead = false,
      referrer = false;
    await context.route(
      "https://avatars.githubusercontent.com/**",
      async (route: any) => {
        avatarRead = true;
        referrer = !!route.request().headers().referer;
        if (failed) return route.abort();
        return route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="130" height="130"><rect width="130" height="130" fill="#cde6f0"/><path d="M0 100L30 54L60 90L92 41L130 97V130H0" fill="#315a72"/><circle cx="50" cy="39" r="16" fill="#f39942"/></svg>',
        });
      },
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(origin + "/#/settings/account");
    await page.locator(".account-page img").waitFor();
    await page.getByText("Safari · iOS").waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert.equal(avatarRead, true);
    assert.equal(referrer, false);
    assert.equal(await page.locator('input[type="file"]').count(), 0);
    await shot("desktop");
    await page.setViewportSize({ width: 1920, height: 1192 });
    await shot("wide", false);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator(".account-trigger").first().click();
    await page
      .getByRole("menuitem", {
        name: en ? "Sign out" : "退出登录",
        exact: true,
      })
      .waitFor();
    await shot("menu", false);
    await page.keyboard.press("Escape");
    await button(en ? "View public profile" : "查看公开资料").click();
    const drawer = page.getByRole("dialog");
    await drawer.locator("img").waitFor();
    assert.ok(!(await drawer.innerText()).includes("@example.invalid"));
    await shot("public", false);
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "hidden" });
    await page.locator("#display-name").fill("  ");
    await page.locator("form [role=alert]").waitFor();
    await shot("validation", false);
    await button(en ? "Cancel changes" : "取消修改").click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot("mobile", false);
    await page
      .locator(".account-sessions")
      .evaluate((table: HTMLElement) =>
        table.scrollIntoView({ block: "center" }),
      );
    await shot("mobile-sessions", false);
    await page.setViewportSize({ width: 1280, height: 800 });
    const signOut = en ? "Sign out other sessions" : "退出其他会话";
    await button(signOut).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: signOut, exact: true })
      .click();
    await page.getByRole("alertdialog").waitFor({ state: "hidden" });
    await page
      .getByText(en ? "Only this session" : "仅当前会话", { exact: true })
      .waitFor();
    assert.equal(await page.locator(".account-sessions tbody tr").count(), 1);
    assert.equal(await button(signOut).count(), 0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot("revoked");
    await page.locator("#member-bio").fill("Updated profile");
    await page.locator("#display-name").fill("Alice Chen (Team)");
    await page.locator(".account-trigger").first().click();
    await page
      .getByRole("menuitem", {
        name: en ? "Sign out" : "退出登录",
        exact: true,
      })
      .click();
    await page.getByRole("alertdialog").waitFor();
    await shot("logout-guard", false);
    await page.keyboard.press("Escape");
    await page.getByRole("alertdialog").waitFor({ state: "hidden" });
    assert.equal(
      await page.locator("#member-bio").inputValue(),
      "Updated profile",
    );
    await button(en ? "Cancel changes" : "取消修改").click();
    failed = true;
    await page.reload();
    await page
      .getByText(en ? "Only this session" : "仅当前会话", { exact: true })
      .waitFor();
    await page.waitForLoadState("networkidle");
    assert.equal(await page.locator(".account-page img").count(), 0);
    await shot("fallback");
    await button(en ? "Set or change password" : "设置或修改密码").click();
    await page.locator("#new-password").waitFor();
    await shot("password");
    await page.route("**/api/v1/auth/github/start", (route: any) =>
      route.abort(),
    );
    const intent = page.waitForRequest((req: any) =>
      req.url().endsWith("/auth/github/start"),
    );
    await button(
      en ? "Verify again with GitHub" : "使用 GitHub 重新验证",
    ).click();
    assert.equal((await intent).postDataJSON().reauthenticate, "account");
    await context.close();
  }
});
