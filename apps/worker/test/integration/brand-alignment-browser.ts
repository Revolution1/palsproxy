import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("demo and live navigation use the same brand geometry and appearance", async (t) => {
  const demoURL = process.env.PALSPROXY_DEMO_URL;
  assert.ok(demoURL, "Provide the local demo URL for paired capture");
  const origin = "http://127.0.0.1:18807";
  const fixture = await circleFixture(t, { runtime: true, origin });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const mobile of [false, true]) {
    const viewport = mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 1000 };
    const live = await spaContext(browser, fixture, origin, "zh-CN", "owner");
    const demo = await browser.newContext({ viewport });
    const pages = [await demo.newPage(), await live.newPage()];
    await pages[1].setViewportSize(viewport);
    const measurements = [];
    for (const [index, page] of pages.entries()) {
      await page.goto((index ? origin : demoURL) + "/#/sources");
      if (mobile) {
        const menu = page.locator("button.mobile-menu");
        await menu.click();
      }
      const brand = page
        .locator(mobile ? ".mobile-nav .brand" : ".sidebar .brand")
        .first();
      await brand.waitFor();
      await brand.locator("img.brand-mark").evaluate(async (image: HTMLImageElement) => { await image.decode(); });
      assert.equal(await brand.locator("img.brand-mark").getAttribute("src"), "/brand/palsproxy-mark.svg");
      assert.equal(await page.locator('link[rel="icon"]').getAttribute("href"), "/brand/palsproxy-icon.svg");
      measurements.push(
        await brand.evaluate((element: HTMLElement) => {
          const mark = element.querySelector(".brand-mark")!;
          const style = getComputedStyle(element),
            icon = getComputedStyle(mark);
          return {
            text: element.textContent,
            fontSize: style.fontSize,
            fontWeight: style.fontWeight,
            gap: style.gap,
            width: mark.getBoundingClientRect().width,
            height: mark.getBoundingClientRect().height,
            radius: icon.borderRadius,
            background: icon.backgroundColor,
          };
        }),
      );
      if (process.env.PALSPROXY_SCREENSHOT_DIR) {
        const base = resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `brand-${index ? "live" : "demo"}-${mobile ? "mobile" : "desktop"}`,
        );
        await page.screenshot({ path: base + ".png" });
        await brand.screenshot({ path: base + "-detail.png" });
      }
    }
    assert.deepEqual(measurements[0], measurements[1]);
    await demo.close();
    await live.close();
  }
  const anonymous = await spaContext(browser, fixture, origin, "zh-CN");
  await anonymous.clearCookies();
  const login = await anonymous.newPage();
  await login.goto(origin + "/#/login");
  const identity = login.locator(".instance-header .brand");
  await identity.waitFor();
  await identity.locator("img.brand-mark").evaluate(async (image: HTMLImageElement) => { await image.decode(); });
  if (process.env.PALSPROXY_SCREENSHOT_DIR) await login.screenshot({ path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, "brand-live-login.png") });
  await anonymous.close();

});
