import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("capture member directory against approved demo at desktop and mobile sizes", async (t) => {
  const demoURL = process.env.PALSPROXY_DEMO_URL;
  const output = process.env.PALSPROXY_SCREENSHOT_DIR;
  assert.ok(demoURL && output);
  const origin = "http://127.0.0.1:18838";
  const f = await circleFixture(t, { runtime: true, origin });
  await f.db
    .prepare("UPDATE members SET display_name='Alex' WHERE id=?")
    .bind(f.ids.owner)
    .run();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const mobile of [false, true]) {
    const viewport = mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 1000 };
    const demo = await browser.newContext({ viewport });
    const live = await spaContext(browser, f, origin, "zh-CN", "owner");
    for (const [index, context] of [demo, live].entries()) {
      const page = await context.newPage();
      await page.setViewportSize(viewport);
      await page.goto((index ? origin : demoURL) + "/#/circle");
      await page
        .getByRole("heading", { name: "朋友圈", exact: true })
        .waitFor();
      await page.waitForLoadState("networkidle");
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await page.screenshot({
        path: resolve(
          output,
          `directory-pair-${index ? "live" : "demo"}-${mobile ? "mobile" : "desktop"}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
      await context.close();
    }
  }
});
