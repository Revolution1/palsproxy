import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import { Response } from "miniflare";


test("capture matched owner source creation and detail tasks in demo and live", async t => {
  const demoURL = process.env.PALSPROXY_DEMO_URL;
  const output = process.env.PALSPROXY_SCREENSHOT_DIR;
  assert.ok(demoURL && output, "Set demo URL and screenshot directory");
  const origin = "http://127.0.0.1:18808", f = await circleFixture(t, {runtime: true, origin, outboundService: async () => new Response(Array.from({length: 8}, (_, i) => "ss://" + btoa("aes-128-gcm:paired-" + i) + `@edge-${i}.example.invalid:443#Node-${i}`).join("\n"))});
  await f.db.prepare("UPDATE members SET display_name='Alex' WHERE id=?").bind(f.ids.owner).run();
  const response = await f.request("/sources", "owner", "POST", {
    name: "我的机场订阅", kind: "subscription_url", url: "https://example.invalid/paired",
  });
  assert.equal(response.status, 201);
  const source = await response.json();
  let ready;
  for (let attempt = 0; attempt < 50; attempt++) {
    ready = await (await f.request("/sources/" + source.id, "owner")).json();
    if (ready.remote.sync.state === "succeeded") break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(ready.nodes.length, 8);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const mobile of [false, true]) {
    const viewport = mobile ? {width: 390, height: 844} : {width: 1440, height: 1000};
    const demo = await browser.newContext({viewport}), live = await spaContext(browser, f, origin, "zh-CN", "owner");
    const pages = [await demo.newPage(), await live.newPage()];
    await pages[1].setViewportSize(viewport);
    for (const [index, page] of pages.entries()) {
      page.setDefaultTimeout(10000);
      const base = index ? origin : demoURL;
      await page.goto(base + "/#/sources");
      await page.getByRole("button", {name: "添加来源", exact: true}).click();
      await page.getByRole("textbox", {name: "来源名称", exact: true}).fill("新的共享来源");
      await page.screenshot({path: resolve(output, `source-pair-create-${index ? "live" : "demo"}-${mobile ? "mobile" : "desktop"}.png`), fullPage: false});
      // Explicitly discard the draft before capturing the detail task.
      await page.getByRole("button", {name: "取消", exact: true}).click();
      if (index) await page.getByRole("alertdialog").getByRole("button", {name: "放弃修改并离开", exact: true}).click();
      if (index) await page.goto(base + "/#/sources/" + source.id);
      else await page.getByRole("button", {name: "查看来源", exact: true}).first().click();
      if (index) await page.getByRole("heading", {name: "我的机场订阅", exact: true}).waitFor();
      else await page.getByRole("dialog").getByRole("heading", {name: "我的机场订阅", exact: true}).waitFor();
      if (!index) await page.getByRole("dialog").getByRole("heading", {name: "我的机场订阅", exact: true}).click();
      if (index && mobile) {
        const summary = await page.locator("dl").boundingBox();
        assert.ok(summary && summary.height < 160, "Mobile metadata should remain compact");
        const sync = await page.getByText("同步成功", {exact: true}).boundingBox();
        assert.ok(sync && sync.y + sync.height < viewport.height, "Sync status should be visible in the first viewport");
      }
      await page.mouse.move(0, 0);
      await page.screenshot({path: resolve(output, `source-pair-detail-${index ? "live" : "demo"}-${mobile ? "mobile" : "desktop"}.png`), fullPage: false});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
    await demo.close();
    await live.close();
  }
  const english = await spaContext(browser, f, origin, "en", "owner"), page = await english.newPage();
  await page.goto(origin + "/#/sources/" + source.id);
  await page.getByText("Sync succeeded", {exact: true}).waitFor();
  const summary = await page.locator("dl").boundingBox();
  assert.ok(summary && summary.height < 160);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({path: resolve(output, "source-detail-compact-en.png")});
  await page.waitForLoadState("networkidle");
  await english.close();
});
