import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("activity filters, pagination and refresh preserve the task in both languages", async (t) => {
  const origin = "http://127.0.0.1:18862";
  const f = await circleFixture(t, { runtime: true, origin });
  const resource = crypto.randomUUID();
  await f.db.batch(
    Array.from({ length: 55 }, (_, index) =>
      f.db
        .prepare(
          "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) VALUES(?,?,?,?,?)",
        )
        .bind(
          crypto.randomUUID(),
          f.ids.alice,
          index === 0 ? "source.sync_failed" : "source.sync_succeeded",
          resource,
          new Date(Date.now() - index * 1000).toISOString(),
        ),
    ),
  );
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang, "alice");
    const page = await context.newPage();
    await page.goto(origin + "/#/activity");
    const main = page.locator("main");
    await main
      .locator('.event-row[data-result="failed"]')
      .getByText(en ? "Sync source" : "同步来源", { exact: true })
      .waitFor();
    await page
      .getByRole("combobox", { name: en ? "Object type" : "对象类型" })
      .click();
    await page
      .getByRole("option", { name: en ? "Sources" : "节点源", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: en ? "Time range" : "时间范围" })
      .click();
    await page
      .getByRole("option", {
        name: en ? "Last 1 day" : "最近 1 天",
        exact: true,
      })
      .click();
    await page.waitForURL(/from=/);
    await page.waitForLoadState("networkidle");
    await page.waitForFunction(
      () => document.querySelectorAll("main .event-row").length === 50,
    );
    assert.equal(await main.locator(".event-row").count(), 50);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `activity-real-${lang}.png`,
        ),
        animations: "disabled",
      });
    await page
      .getByRole("button", { name: en ? "Next page" : "下一页", exact: true })
      .click();
    await page.waitForFunction(
      () => document.querySelectorAll("main .event-row").length === 5,
    );
    const url = page.url();
    assert.ok(url.includes("cursor="));
    assert.ok(url.includes("object=source"));
    assert.ok(url.includes("from="));
    await page.reload();
    await page.waitForFunction(
      () => document.querySelectorAll("main .event-row").length === 5,
    );
    await page
      .getByRole("button", {
        name: en ? "Only this object" : "仅看此对象",
        exact: true,
      })
      .first()
      .click();
    await page.waitForFunction(
      () => document.querySelectorAll("main .event-row").length === 50,
    );
    assert.ok(page.url().includes("resource_id="));
    assert.equal(page.url().includes("cursor="), false);
    assert.equal(
      await main
        .getByRole("button", {
          name: en ? "Only this object" : "仅看此对象",
          exact: true,
        })
        .count(),
      0,
    );
    await main
      .getByRole("combobox", { name: en ? "Result" : "操作结果", exact: true })
      .click();
    await page
      .getByRole("option", { name: en ? "Failed" : "失败", exact: true })
      .click();
    await page.waitForFunction(
      () => document.querySelectorAll(".event-row").length === 1,
    );
    assert.match(page.url(), /result=failed/);
    const beforeRefresh = page.url();
    await main
      .getByRole("button", { name: en ? "Refresh" : "刷新", exact: true })
      .click();
    await page.waitForURL((url: URL) => url.href !== beforeRefresh);
    assert.ok(page.url().includes("resource_id="));
    await main.locator('.event-row[data-result="failed"]').waitFor();
    await page
      .getByRole("combobox", { name: en ? "Object type" : "对象类型" })
      .click();
    await page
      .getByRole("option", {
        name: en ? "Sign-in sessions" : "登录会话",
        exact: true,
      })
      .click();
    await page.waitForURL((url: URL) => !url.href.includes("resource_id="));
    await page
      .getByRole("status")
      .filter({ hasText: en ? "No matching records" : "没有符合筛选条件" })
      .waitFor();
    await page
      .getByRole("button", {
        name: en ? "Clear filters" : "清除筛选",
        exact: true,
      })
      .click();
    await page.waitForFunction(
      () => document.querySelectorAll("main .event-row").length === 50,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
      false,
    );
    let unavailable = true;
    const requestId = crypto.randomUUID();
    await context.route(/\/api\/v1\/activity(?:\?|$)/, async (route: any) => {
      if (unavailable)
        await route.fulfill({
          status: 503,
          headers: { "X-Request-Id": requestId },
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "temporarily_unavailable",
              message: "test",
              retryable: true,
            },
          }),
        });
      else await route.fallback();
    });
    await page.reload();
    await page.getByRole("alert").waitFor();
    await page.getByText(requestId, { exact: true }).waitFor();
    assert.equal(
      await page
        .locator("main")
        .evaluate(
          (element: HTMLElement) => element.scrollWidth > element.clientWidth,
        ),
      false,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `activity-error-${lang}.png`,
        ),
        animations: "disabled",
      });
    unavailable = false;
    await page
      .getByRole("button", {
        name: en ? "Check again" : "重新检查",
        exact: true,
      })
      .click();
    await page.waitForFunction(
      () => document.querySelectorAll("main .event-row").length === 50,
    );
    assert.equal(await page.getByText(requestId, { exact: true }).count(), 0);
    if (
      process.env.PALSPROXY_DEMO_URL &&
      process.env.PALSPROXY_SCREENSHOT_DIR
    ) {
      const demo = await browser.newContext({ viewport: page.viewportSize() });
      const reference = await demo.newPage();
      await reference.goto(process.env.PALSPROXY_DEMO_URL + "/#/activity");
      await reference
        .getByRole("heading", { name: "活动记录", exact: true })
        .waitFor();
      await reference.getByRole("combobox").click();
      await reference
        .getByRole("option", { name: "成员视角", exact: true })
        .click();
      await reference.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `activity-demo-${lang}.png`,
        ),
        animations: "disabled",
      });
      await demo.close();
    }
    await context.close();
  }
});
