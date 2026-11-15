import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { subscriptionSyncHistory } from "../fixtures/subscription-sync-history.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("source update history shows real scheduled outcomes, safe counts and revoked sharing in both languages", async (t) => {
  const origin = "http://127.0.0.1:18876",
    f = await circleFixture(t, { runtime: true, origin });
  const { source, sub } = await subscriptionSyncHistory(f);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    await f.db
      .prepare("UPDATE sources SET visibility='circle',sharing=? WHERE id=?")
      .bind(
        JSON.stringify({
          visibility: "circle",
          groups: [],
          excluded_member_ids: [],
        }),
        source.id,
      )
      .run();
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang, "bob"),
      page = await context.newPage();
    await page.goto(origin + `/#/subscriptions/${sub.id}?tab=history`);
    const region = page.getByRole("region", {
      name: en ? "Selected sources: sync history" : "所选来源的同步记录",
      exact: true,
    });
    await region
      .getByText(
        en
          ? "Source nodes 2 → 2 · Added 1 · Removed 1 · Renamed 1"
          : "来源节点 2 → 2 · 新增 1 · 移除 1 · 改名 1",
        { exact: true },
      )
      .waitFor();
    await region
      .getByText(en ? "Sync failed" : "同步失败", { exact: true })
      .waitFor();
    assert.equal(
      await region
        .getByText(en ? "Scheduled sync" : "定时同步", { exact: true })
        .count(),
      2,
    );
    assert.equal(
      await region
        .getByRole("button", {
          name: en ? "Compare configuration" : "对比配置",
          exact: true,
        })
        .count(),
      0,
    );
    await region.scrollIntoViewIfNeeded();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-source-updates-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    const fail = (route: any) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "storage_unavailable",
            message: "test",
            retryable: true,
          },
        }),
      });
    await page.route("**/source-updates", fail);
    await region
      .getByRole("button", {
        name: en ? "Refresh latest" : "刷新最新记录",
        exact: true,
      })
      .click();
    await region
      .getByRole("button", {
        name: en ? "Check again" : "重新检查",
        exact: true,
      })
      .waitFor();
    assert.equal(
      await region
        .getByRole("link", { name: source.name, exact: true })
        .count(),
      0,
    );
    await page.unroute("**/source-updates", fail);
    await region
      .getByRole("button", {
        name: en ? "Check again" : "重新检查",
        exact: true,
      })
      .click();
    await region
      .getByText(en ? "Sync failed" : "同步失败", { exact: true })
      .waitFor();
    await f.db
      .prepare("UPDATE sources SET visibility='private',sharing=? WHERE id=?")
      .bind(
        JSON.stringify({
          visibility: "private",
          groups: [],
          excluded_member_ids: [],
        }),
        source.id,
      )
      .run();
    await region
      .getByRole("button", {
        name: en ? "Refresh latest" : "刷新最新记录",
        exact: true,
      })
      .click();
    await region
      .getByText(
        en
          ? "No visible sync records. Manual nodes do not have upstream sync tasks."
          : "暂无可见同步记录。手动节点没有上游同步任务。",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      await region
        .getByRole("link", { name: source.name, exact: true })
        .count(),
      0,
    );
    await context.close();
  }
});
