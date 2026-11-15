import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("admin member detail preserves transient drafts and removes them on detail or list denial", async (t) => {
  const origin = "http://127.0.0.1:18938";
  const f = await circleFixture(t, { runtime: true, origin });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang, "owner");
    const page = await context.newPage();
    let code = 200,
      target = "/api/v1/admin/members/" + f.ids.alice;
    const writes: string[] = [];
    page.on("request", (r: any) => {
      if (r.url().includes("/api/v1/") && !["GET", "HEAD"].includes(r.method()))
        writes.push(r.url());
    });
    await page.route("**/api/v1/admin/members**", async (route: any) => {
      if (code === 200 || new URL(route.request().url()).pathname !== target)
        return route.fallback();
      return route.fulfill({
        status: code,
        contentType: "application/json",
        body: JSON.stringify({
          request_id: crypto.randomUUID(),
          error: {
            code: code === 403 ? "forbidden" : "internal_error",
            message: "Unavailable",
            retryable: code !== 403,
            next_action: code === 403 ? "request_access" : "retry",
          },
        }),
      });
    });
    const refresh = async (next: number) => {
      await context.setOffline(true);
      await page.waitForFunction(() => !navigator.onLine);
      code = next;
      const response = page.waitForResponse(
        (r: any) => new URL(r.url()).pathname === target && r.status() === next,
      );
      await context.setOffline(false);
      await response;
    };
    await page.goto(origin + "/#/admin/users");
    const open = page
      .getByRole("row")
      .filter({ hasText: "alice@example.invalid" })
      .getByRole("button", { name: en ? "Details" : "详情", exact: true });
    await open.click();
    const dialog = page.getByRole("dialog");
    const role = dialog.getByRole("combobox", {
      name: en ? "Role" : "角色",
      exact: true,
    });
    await role.click();
    await page
      .getByRole("option", {
        name: en ? "Administrator" : "管理员",
        exact: true,
      })
      .click();
    await refresh(503);
    await dialog.getByRole("alert").waitFor();
    assert.match(await role.innerText(), en ? /Administrator/ : /管理员/);
    assert.equal(
      await dialog
        .getByRole("button", { name: en ? "Save" : "保存", exact: true })
        .isDisabled(),
      true,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `admin-member-read-recovery-${lang}.png`,
        ),
        fullPage: true,
      });
    await refresh(403);
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await page.locator("#member-role").count(), 0);
    target = "/api/v1/admin/members";
    await refresh(200);
    assert.equal(await dialog.count(), 0);
    await open.click();
    await role.waitFor();
    assert.match(await role.innerText(), en ? /Member/ : /成员/);
    target = "/api/v1/admin/members";
    await refresh(403);
    await dialog.waitFor({ state: "hidden" });
    assert.equal(
      await page.getByText("alice@example.invalid", { exact: true }).count(),
      0,
    );
    await refresh(200);
    await open.waitFor();
    assert.equal(await dialog.count(), 0);
    assert.deepEqual(writes, []);
    await context.close();
  }
});
