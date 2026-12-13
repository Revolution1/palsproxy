import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("capture subscription list, default detail and creation against the approved demo", async (t) => {
  const demoURL = process.env.PALSPROXY_DEMO_URL;
  const output = process.env.PALSPROXY_SCREENSHOT_DIR;
  assert.ok(demoURL && output);
  const origin = "http://127.0.0.1:18812";
  const f = await circleFixture(t, { runtime: true, origin });
  await f.db
    .prepare("UPDATE members SET display_name='Alex' WHERE id=?")
    .bind(f.ids.owner)
    .run();
  const sourceResponse = await f.request("/sources", "owner", "POST", {
    name: "我的机场订阅",
    kind: "manual",
    nodes: [
      {
        name: "Synthetic node",
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic-paired-subscription",
      },
    ],
  });
  assert.equal(sourceResponse.status, 201);
  const source = await sourceResponse.json();
  const response = await f.request("/subscriptions", "owner", "POST", {
    name: "日常连接",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: false, selector: { mode: "all" } },
    ],
  });
  assert.equal(response.status, 201);
  const subscription = await response.json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const mobile of [false, true]) {
    const viewport = mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 1000 };
    const demo = await browser.newContext({ viewport });
    const live = await spaContext(browser, f, origin, "zh-CN", "owner");
    const pages = [await demo.newPage(), await live.newPage()];
    await pages[1].setViewportSize(viewport);
    for (const [index, page] of pages.entries()) {
      page.setDefaultTimeout(10000);
      const base = index ? origin : demoURL;
      for (const task of ["list", "detail", "create", "inputs", "advanced"]) {
        const path =
          task === "list"
            ? "/subscriptions"
            : task === "create"
              ? "/subscriptions/new"
              : index
                ? "/subscriptions/" + subscription.id
                : "/profiles/daily";
        await page.goto(
          base + "/#" + path + (task === "inputs" || task === "advanced" ? "?tab=" + task : ""),
        );
        await page
          .getByRole("heading", {
            name:
              task === "list"
                ? "我的订阅"
                : task === "create"
                  ? "创建订阅"
                  : "日常连接",
            exact: true,
          })
          .waitFor();
        if (task === "create")
          await page
            .getByRole("textbox", { name: "订阅名称", exact: true })
            .fill("新的订阅");
        if (task === "inputs" && index) {
          await page
            .getByRole("button", { name: "管理来源", exact: true })
            .click();
          await page
            .getByRole("button", { name: "调整节点选择", exact: true })
            .click();
          await page
            .getByRole("button", { name: "输出别名", exact: true })
            .click();
        }
        await page.waitForLoadState("networkidle");
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          fullPage: task === "inputs",
          animations: "disabled",
          path: resolve(
            output,
            `subscription-pair-${task}-${index ? "live" : "demo"}-${mobile ? "mobile" : "desktop"}.png`,
          ),
        });
        const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
        // The approved demo's advanced code cards overflow on mobile. Preserve
        // that baseline as evidence; every real page must still fit its viewport.
        if (!index && mobile && task === "advanced")
          t.diagnostic(`Demo advanced mobile fits viewport: ${fits}`);
        else assert.equal(fits, true, `${index ? "live" : "demo"} ${task} ${mobile ? "mobile" : "desktop"}`);
      }
    }
    await demo.close();
    await live.close();
  }
});
