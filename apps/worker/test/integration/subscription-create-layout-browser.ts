import { activateWithKeyboard, launchBrowser, spaContext, assertAuditSurface } from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";


const surge = process.env.PALSPROXY_CLIENT_TARGET === "surge";
const singBox = process.env.PALSPROXY_CLIENT_TARGET === "sing-box";

test("subscription creation uses a responsive summary and reveals invalid folded node selections", async (t) => {
  const origin = "http://127.0.0.1:18813";
  const f = await circleFixture(t, { runtime: true, origin });
  const response = await f.request("/sources", "alice", "POST", {
    name: "Layout source",
    kind: "manual",
    nodes: [
      {
        name: "Layout node",
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic-layout-node",
      },
    ],
  });
  assert.equal(response.status, 201);
  const source = await response.json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en";
    const context = await spaContext(browser, f, origin, language);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    let writes = 0;
    page.on("request", (request: any) => {
      if (
        request.method() === "POST" &&
        request.url().endsWith("/subscriptions")
      )
        writes++;
    });
    await page.goto(origin + "/#/subscriptions/new");
    const name = page.getByRole("textbox", {
      name: en ? "Subscription name" : "订阅名称",
      exact: true,
    });
    assert.equal(
      await name.inputValue(),
      en ? "My daily subscription" : "我的日常订阅",
    );
    await activateWithKeyboard(
      page.getByRole("combobox", {
        name: en ? "Client format" : "客户端格式",
        exact: true,
      }),
    );
    assert.equal(await page.getByRole("option").count(), 3);
    await activateWithKeyboard(
      page.getByRole("option", {
        name: surge ? "Surge" : singBox ? "sing-box" : "Mihomo (Clash Meta)",
        exact: true,
      }),
    );
    const advanced = page.getByRole("button", {
      name: en ? "Developer options" : "开发者选项",
      exact: true,
    });
    assert.equal(await advanced.getAttribute("aria-expanded"), "false");
    await activateWithKeyboard(advanced);
    await page
      .getByRole("button", {
        name: en ? "Change template" : "更换模板",
        exact: true,
      })
      .waitFor();
    await activateWithKeyboard(advanced);
    const filters = page.getByRole("tablist");
    const filterRect = await filters.boundingBox();
    assert.ok(filterRect);
    for (const tab of await filters.getByRole("tab").all()) {
      const rect = await tab.boundingBox();
      assert.ok(rect && rect.height <= 48);
      assert.ok(
        rect.y >= filterRect.y &&
          rect.y + rect.height <= filterRect.y + filterRect.height,
      );
    }
    await activateWithKeyboard(
      page.getByRole("checkbox", { name: /Layout source/ }),
      "Space",
    );
    const badge = page.locator('.source-choice [data-slot="badge"]');
    const badgeRect = await badge.boundingBox();
    assert.ok(
      badgeRect && badgeRect.width < 100,
      "source status remains a compact badge",
    );
    const summary = page.getByRole("complementary", {
      name: en ? "This subscription" : "这份订阅",
      exact: true,
    });
    assert.ok(
      (await summary.innerText()).includes(
        en ? "1 source selected" : "已选 1 个来源",
      ),
    );
    const formRect = await page.locator("form.subscription-form").boundingBox();
    const summaryRect = await summary.boundingBox();
    assert.ok(formRect && summaryRect);
    assert.equal(
      await summary.evaluate(
        (element: HTMLElement) =>
          getComputedStyle(element).gridTemplateColumns.split(" ").length,
      ),
      1,
      "summary remains a single column independent of list card styles",
    );
    assert.ok(
      summaryRect.height < 460,
      "summary uses consistent compact paragraph spacing",
    );
    assert.ok(
      en
        ? summaryRect.y >= formRect.y + formRect.height
        : summaryRect.x >= formRect.x + formRect.width,
    );
    const adjust = page.getByRole("button", {
      name: en ? "Adjust node selection" : "调整节点选择",
      exact: true,
    });
    assert.equal(await adjust.getAttribute("aria-expanded"), "false");
    await activateWithKeyboard(adjust);
    await activateWithKeyboard(
      page.getByRole("combobox", {
        name: en ? "Node selection" : "节点选择方式",
        exact: true,
      }),
    );
    await activateWithKeyboard(
      page.getByRole("option", {
        name: en ? "Use selected nodes" : "固定选中的节点",
        exact: true,
      }),
    );
    await activateWithKeyboard(adjust);
    const create = page.getByRole("button", {
      name: en ? "Create subscription" : "创建订阅",
      exact: true,
    });
    await activateWithKeyboard(create);
    assert.equal(await adjust.getAttribute("aria-expanded"), "true");
    assert.equal(writes, 0);
    await activateWithKeyboard(
      page.getByRole("checkbox", { name: /Layout node/ }),
      "Space",
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
      "expanded creation form fits the viewport",
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-create-layout-${surge ? "surge-" : singBox ? "sing-box-" : ""}${language}.png`,
        ),
        fullPage: true,
      });
    }
    await activateWithKeyboard(create);
    await page.waitForURL(/#\/subscriptions\/[a-f0-9-]+$/);
    assert.equal(writes, 1);
    const id = page.url().split("/subscriptions/")[1];
    const saved = await (
      await f.request("/subscriptions/" + id, "alice")
    ).json();
    assert.equal(saved.target, surge ? "surge" : singBox ? "sing-box" : "clash-meta");
    assert.deepEqual(saved.inputs[0].selector, {
      mode: "fixed",
      node_ids: [source.nodes[0].id],
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.waitForLoadState("networkidle");
    await assertAuditSurface(page);
    await page.close();
    await context.unrouteAll({ behavior: "wait" });
    await context.close();
  }
});
