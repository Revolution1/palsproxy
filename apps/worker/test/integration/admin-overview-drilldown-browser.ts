import {
  activateWithKeyboard,
  assertAuditSurface,
} from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import app from "../../src/index.ts";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
for (const lang of ["zh-CN", "en"])
  test("admin overview failure drilldown " + lang, async (t) => {
    const origin = "http://127.0.0.1:18845",
      f = await circleFixture(t, { runtime: true, origin });
    const response = await app.request(
      origin + "/api/v1/sources",
      {
        method: "POST",
        headers: {
          Origin: origin,
          Cookie: f.cookies.alice,
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          name: "Travel sync needs attention",
          kind: "subscription_url",
          url: "https://private.invalid/sub?token=SECRET",
        }),
      },
      f.env,
    );
    assert.equal(response.status, 201);
    const source = await response.json();
    await f.db
      .prepare(
        "UPDATE source_sync_jobs SET state='failed',finished_at=unixepoch(),error_code='source_fetch_failed' WHERE id=?",
      )
      .bind(source.remote.sync.id)
      .run();
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const context = await spaContext(browser, f, origin, lang, "owner"),
      page = await context.newPage();
    await page.goto(origin + "/#/admin");
    await page
      .getByText("Travel sync needs attention", { exact: true })
      .first()
      .waitFor();
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        "overview-failures-" + lang + ".png",
      ),
      fullPage: true,
    });
    await activateWithKeyboard(
      page.getByRole("link", {
        name: lang === "en" ? "View task" : "查看任务",
        exact: true,
      }),
    );
    await page
      .getByRole("heading", {
        name: "Travel sync needs attention",
        exact: true,
      })
      .waitFor();
    assert.ok(page.url().includes("task_id=" + source.remote.sync.id));
    await activateWithKeyboard(
      page.getByRole("button", {
        name: lang === "en" ? "Show all tasks" : "查看全部任务",
        exact: true,
      }),
    );
    assert.ok(!page.url().includes("task_id="));
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await assertAuditSurface(page);
    await context.close();
  });
