import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("plan empty states, routing and in-page navigation on desktop and mobile", async (t) => {
  const origin = "http://127.0.0.1:18894";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const inputs = [];
  for (const [code, name] of [
    ["US", "美国专线"],
    ["JP", "东京线路"],
    ["HK", "香港线路"],
  ]) {
    const response = await f.request("/sources", "alice", "POST", {
      name,
      kind: "manual",
      nodes: Array.from({ length: 78 }, (_, index) => ({
        name: code + " Premium " + String(index + 1).padStart(2, "0"),
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic-layout-" + code + "-" + index,
      })),
    });
    assert.equal(response.status, 201);
    inputs.push({
      source_id: (await response.json()).id,
      required: false,
      selector: { mode: "all" },
    });
  }
  const created = await f.request("/subscriptions", "alice", "POST", {
    name: "我的日常订阅",
    target: "clash-meta",
    inputs,
  });
  assert.equal(created.status, 201);
  const sub = await created.json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const [lang, width, height] of [
    ["zh-CN", 1440, 960],
    ["zh-CN", 390, 844],
    ["en", 340, 740],
  ] as const) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    await page.setViewportSize({ width, height });
    const inspect = async (name: string) => {
      await page.waitForLoadState("networkidle");
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
        name,
      );
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `${name}-${width}.png`,
          ),
          animations: "disabled",
        });
    };
    await page.goto(origin + "/#/recipes");
    const empty = page.getByRole("heading", {
      name: en ? "No personal plans yet" : "还没有个人方案",
    });
    await empty.waitFor();
    await inspect("personal-plans");
    assert.equal(await page.locator("#recipe-type").isVisible(), false);
    await page
      .getByRole("link", { name: en ? "Browse presets" : "浏览内置预设" })
      .click();
    await page.waitForURL(/catalog=builtin/);
    await page.locator("#recipe-type").waitFor();
    await page.goBack();
    await empty.waitFor();
    await page
      .getByRole("link", { name: en ? "Browse shared plans" : "查看朋友分享" })
      .click();
    await page.waitForURL(/catalog=shared/);
    await page.goto(origin + "/#/recipes?kind=template");
    await page.locator("#recipe-type").waitFor();
    await page
      .getByRole("button", {
        name: en ? "Clear filters" : "清除筛选",
        exact: true,
      })
      .click();
    await empty.waitFor();
    await page.goto(origin + "/#/subscriptions/" + sub.id);
    await page
      .getByText(en ? "All 234 nodes selected" : "已选全部 234 个节点", {
        exact: true,
      })
      .waitFor();
    const details = page.getByRole("button", {
      name: en ? /^View node / : /^查看节点 /,
    });
    await details.first().waitFor();
    assert.equal(await details.count(), 10);
    await inspect("daily-subscription");
    const panel = page.getByRole("region", {
      name: en ? "Private subscription link" : "私密订阅链接",
      exact: true,
    });
    const copy = await panel
      .getByRole("button", { name: /Mihomo/ })
      .first()
      .boundingBox();
    const format = await panel.getByRole("combobox").boundingBox();
    assert.ok(copy && format && copy.y + copy.height < height);
    if (width >= 1000) assert.ok(Math.abs(copy.y - format.y) < 6);
    await details.first().click();
    const drawer = page.getByRole("dialog");
    await drawer
      .getByText(en ? "Original name" : "原名", { exact: true })
      .waitFor();
    await page.waitForFunction(() => {
      const box = document
        .querySelector('[role="dialog"]')
        ?.getBoundingClientRect();
      return box && Math.abs(box.right - innerWidth) < 1;
    });
    await inspect("node-info");
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "hidden" });
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("aria-haspopup") === "dialog",
    );
    assert.equal(
      await details
        .first()
        .evaluate((element: HTMLElement) => document.activeElement === element),
      true,
    );
    const routing = page
      .locator("section")
      .filter({ has: page.locator("#routing-openai") })
      .last();
    await routing
      .getByRole("combobox", { name: "Netflix", exact: true })
      .waitFor();
    const candidates = routing.getByRole("button", {
      name: en ? "Netflix candidates (234)" : "Netflix 的候选节点（234）",
    });
    await candidates.waitFor();
    assert.equal(await routing.getByRole("combobox").count(), 4);
    assert.equal(await routing.getByText(/US Premium/).count(), 0);
    assert.ok(
      await routing.evaluate(
        (el: HTMLElement) => el.scrollWidth <= el.clientWidth,
      ),
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await routing.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `routing-${width}.png`,
        ),
        animations: "disabled",
      });
    await candidates.click();
    await drawer.getByText("US Premium 01", { exact: true }).waitFor();
    assert.equal(await drawer.getByRole("listitem").count(), 234);
    await drawer.getByRole("searchbox").fill("jp premium 78");
    await drawer.getByText("JP Premium 78", { exact: true }).waitFor();
    assert.equal(await drawer.getByRole("listitem").count(), 1);
    await drawer.getByRole("searchbox").fill("");
    await page.waitForFunction(() => {
      const box = document
        .querySelector('[role="dialog"]')
        ?.getBoundingClientRect();
      return box && Math.abs(box.right - innerWidth) < 1;
    });
    await inspect("service-candidates");
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "hidden" });
    await routing
      .getByRole("button", {
        name: en ? "More services" : "更多服务",
        exact: true,
      })
      .click();
    await routing
      .getByRole("combobox", { name: "Claude", exact: true })
      .waitFor();
    assert.equal(await routing.getByRole("combobox").count(), 8);
    assert.ok(
      await routing
        .locator("table")
        .evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth),
    );
    await routing
      .getByRole("button", {
        name: en ? "Show fewer services" : "收起其他服务",
        exact: true,
      })
      .click();
    assert.equal(await routing.getByRole("combobox").count(), 4);
    const next = page.getByRole("button", {
      name: en ? "Next" : "下一页",
      exact: true,
    });
    const advanced = page.getByRole("button", {
      name: en ? "Developer options" : "开发者选项",
      exact: true,
    });
    const history = page.getByRole("button", {
      name: en ? "History and troubleshooting" : "更新记录与故障排查",
      exact: true,
    });
    const yAfterPaint = () =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolve(window.scrollY)),
            );
          }),
      );
    const checkScroll = async (
      key: string,
      button: typeof next,
      change: () => Promise<void>,
    ) => {
      await button.evaluate((el: HTMLElement) =>
        el.scrollIntoView({ block: "center", behavior: "instant" }),
      );
      const before = await yAfterPaint();
      assert.ok(before > 100, "Start well below the top");
      await change();
      const after = await yAfterPaint();
      const max = await page.evaluate(
        () => document.documentElement.scrollHeight - innerHeight,
      );
      // Collapsing a panel near the end can shorten the document below the old offset.
      assert.ok(
        Math.abs(Math.min(before, max) - after) <= 1,
        key + " scrolled from " + before + " to " + after,
      );
    };
    await checkScroll("node page", next, async () => {
      await next.click();
      await page.getByText("2 / 24", { exact: true }).waitFor();
    });
    await checkScroll("back", next, async () => {
      await page.goBack();
      await page.getByText("1 / 24", { exact: true }).waitFor();
    });
    for (const [key, button] of [
      ["developer", advanced],
      ["history", history],
    ] as const) {
      for (const expanded of [true, false]) {
        await checkScroll(
          key + (expanded ? " open" : " close"),
          button,
          async () => {
            await button.click();
            await button
              .and(page.locator('[aria-expanded="' + expanded + '"]'))
              .waitFor();
          },
        );
      }
    }

    // A deep link targets its panel. Leaving the subscription still starts at the top.
    await page.goto(origin + "/#/subscriptions/" + sub.id + "?tab=advanced");
    await advanced.and(page.locator('[aria-expanded="true"]')).waitFor();
    await page.waitForFunction(() => {
      const rect = document
        .getElementById("subscription-advanced")
        ?.getBoundingClientRect();
      return scrollY > 0 && rect && rect.top >= 0 && rect.top < innerHeight;
    });
    await page.goto(origin + "/#/subscriptions");
    await page.waitForFunction(() => window.scrollY === 0);
    await context.close();
  }
});
