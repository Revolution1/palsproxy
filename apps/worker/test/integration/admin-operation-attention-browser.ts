import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import { ScriptExecutionRepository } from "../../src/repositories/script-executions.ts";

for (const lang of ["zh-CN", "en"])
  test("operation summary filters and navigation " + lang, async (t) => {
    const origin = "http://127.0.0.1:18846";
    const f = await circleFixture(t, { runtime: true, origin });
    const runs = new ScriptExecutionRepository(f.db);
    const id = await runs.start();
    await runs.finish(id, true);
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const context = await spaContext(browser, f, origin, lang, "owner");
    const page = await context.newPage();
    let writes = 0;
    page.on("request", (request: any) => {
      if (request.url().includes("/api/") && request.method() !== "GET")
        writes++;
    });
    await page.goto(origin + "/#/admin");
    const summary = page.getByRole("region", {
      name: lang === "en" ? "Tasks needing attention" : "需要关注的任务",
      exact: true,
    });
    await summary.getByRole("link").filter({ hasText: "1" }).waitFor();
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        "operation-summary-" + lang + ".png",
      ),
      fullPage: true,
    });
    await summary.locator('a[href*="kind=script&state=attention"]').click();
    await page
      .getByRole("combobox", {
        name: lang === "en" ? "Task state" : "任务状态",
        exact: true,
      })
      .waitFor();
    assert.ok(page.url().includes("state=attention"));
    await page.reload();
    await page
      .getByRole("button", {
        name: lang === "en" ? "Show all tasks" : "查看全部任务",
        exact: true,
      })
      .waitFor();
    await page.goBack();
    await summary
      .getByRole("link", {
        name: lang === "en" ? "View task" : "查看任务",
        exact: true,
      })
      .click();
    assert.ok(page.url().includes("task_id=" + id));
    await page
      .getByRole("button", {
        name: lang === "en" ? "Show all tasks" : "查看全部任务",
        exact: true,
      })
      .click();
    assert.ok(!page.url().includes("task_id="));
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.equal(writes, 0);
    await page.close();
    await context.unrouteAll({ behavior: "wait" });
    await context.close();
  });
