import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import { SourceService } from "../../src/services/sources.ts";

test("a real failed sync links from personal activity to its saved source", async (t) => {
  const origin = "http://127.0.0.1:18864";
  const f = await circleFixture(t, { runtime: true, origin });
  const response = await f.request("/sources", "alice", "POST", {
    name: "Weekend routes",
    kind: "subscription_url",
    url: "https://example.invalid/sub?token=synthetic-private",
  });
  assert.equal(response.status, 201);
  const source = await response.json();
  await SourceService.runPendingSyncs(f.env);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const context = await spaContext(browser, f, origin, lang);
    const page = await context.newPage();
    await page.goto(origin + "/#/activity");
    const failed = page.locator("main ol > li").filter({
      hasText: lang === "en" ? "Source sync failed" : "来源同步失败",
    });
    await failed.waitFor();
    await failed.getByText(source.remote.sync.id, { exact: true }).waitFor();
    assert.equal(await failed.count(), 1);
    assert.ok(
      (await page.locator("main ol > li").first().textContent()).includes(
        lang === "en" ? "Source sync failed" : "来源同步失败",
      ),
    );
    assert.equal(
      await page
        .locator("main")
        .textContent()
        .then((text: string) => text.includes("synthetic-private")),
      false,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `activity-sync-${lang}.png`,
        ),
        animations: "disabled",
      });
    await failed.getByRole("link", { name: source.name, exact: true }).click();
    await page
      .getByRole("heading", { name: source.name, exact: true })
      .waitFor();
    assert.ok(page.url().includes("/sources/" + source.id));
    await page.goBack();
    await failed.waitFor();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await context.close();
  }
});
