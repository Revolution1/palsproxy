import {activateWithKeyboard,assertAuditSurface} from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("asset categories, canonical fixed-version routes, tab state and read-only code work in both languages", async (t) => {
  const origin = "http://127.0.0.1:18877",
    f = await circleFixture(t, { runtime: true, origin });
  const template = await (
    await f.request("/recipes", "alice", "POST", {
      name: "Daily template",
      bundle: {
        sdk_version: "1",
        target: "clash-meta",
        payload: {
          kind: "template",
          format: "json",
          source: JSON.stringify(JSON.parse(await readFile(
            new URL(
              "../../../../packages/subscriptions/examples/template.json",
              import.meta.url,
            ),
            "utf8",
          ))),
        },
      },
    })
  ).json();
  const bundle = {
    sdk_version: "1",
    target: "clash-meta",
    payload: {
      kind: "script",
      language: "javascript",
      description: "Prepare a group for your next trip.",
      source: "export default ctx => ({nodes: ctx.nodes});",
      parameterDefinitions: {
        enabled: { type: "boolean", label: "Enabled", default: false },
        limit: { type: "number", label: "Limit", description: "Maximum number of nodes in this group.", default: 0, integer: true, minimum: 0, maximum: 100 },
        region: { type: "string", label: "Region", required: true, default: "", minLength: 0, maxLength: 80, enum: ["", "A_very_long_region_option_".repeat(3)] },
        note: { type: "string", label: "Note", minLength: 2, maxLength: 40 },
      },
    },
  };
  const script = await (
    await f.request("/recipes", "alice", "POST", {
      name: "Travel processing",
      bundle,
    })
  ).json();
  assert.equal(
    (
      await f.request(
        `/recipes/${script.id}/versions`,
        "alice",
        "POST",
        bundle,
        { "If-Match": '"1"' },
      )
    ).status,
    201,
  );
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    await page.goto(origin + "/#/recipes");
    await page
      .getByRole("link", { name: "Daily template", exact: true })
      .waitFor();
    await page
      .getByRole("link", { name: "Travel processing", exact: true })
      .waitFor();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `asset-library-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    await page.getByRole("combobox", { name: en ? "Template type" : "模板类型", exact: true }).click();
    await page.getByRole("option", { name: en ? "Scripts" : "脚本", exact: true }).click();
    await page
      .getByRole("link", { name: "Travel processing", exact: true })
      .waitFor();
    await page.getByRole("link",{name:"Daily template",exact:true}).waitFor({state:"hidden"});
    assert.equal(
      await page
        .getByRole("link", { name: "Daily template", exact: true })
        .count(),
      0,
    );
    await page.reload();
    await activateWithKeyboard(page
      .getByRole("link", { name: "Travel processing", exact: true }));
    await page
      .getByRole("heading", { name: "Travel processing", exact: true })
      .waitFor();
    assert(page.url().includes(`/recipes/${script.id}/versions/2`));
    await page.getByText(bundle.payload.description, {exact:true}).waitFor();
    await page.getByText(bundle.payload.parameterDefinitions.limit.description, {exact:true}).waitFor();
    await page.getByText(script.id, {exact:true}).waitFor();
    await page.evaluate(() => {
      // Keep test IDs off the system clipboard.
      Object.defineProperty(navigator, "clipboard", {value:{writeText:async (value:string) => document.body.dataset.copied = value}});
    });
    await page.getByRole("button", {name:en ? "Copy ID" : "复制 ID", exact:true}).click();
    assert.equal(await page.locator("body").getAttribute("data-copied"),script.id);
    await page.getByRole("button", {name:en ? "Copy for agent" : "复制给 Agent", exact:true}).click();
    assert.deepEqual(JSON.parse(await page.locator("body").getAttribute("data-copied")),{recipe_id:script.id,version:2});
    await page
      .getByText(en ? "False" : "否", { exact: false })
      .first()
      .waitFor();
    await page.getByText(en ? "Integer · 0 to 100" : "整数 · 0 至 100", {exact:true}).waitFor();
    await page.getByRole("list", {name:en ? "Allowed values" : "可选值"}).waitFor();
    await page.getByText("A_very_long_region_option_".repeat(3), {exact:true}).waitFor();
    await page.getByText(en ? "Length · 2 to 40 characters" : "长度 · 2 至 40 个字符", {exact:true}).waitFor();
    await page.getByText(en ? "Optional; not supplied" : "选填，未传入", {exact:true}).waitFor();
    await page.getByRole("heading", {name:en ? "Parameters" : "参数说明", exact:true}).scrollIntoViewIfNeeded();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `asset-parameters-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    await activateWithKeyboard(page
      .getByRole("tab", {
        name: en ? "Read-only code" : "只读代码",
        exact: true,
      }));
    await page.getByText("JavaScript", { exact: false }).first().waitFor();
    assert.equal(await page.getByRole("textbox").count(), 0);
    await page.reload();
    await page.locator("pre").filter({ hasText: "export default" }).waitFor();
    await page.getByRole("button", { name: en ? "View parameter definitions (JSON)" : "查看参数声明（JSON）" }).click();
    const declaration=JSON.parse(await page.locator("pre code").filter({hasText:"parameterDefinitions"}).innerText());
    assert.equal(declaration.description,bundle.payload.description);
    assert.equal(declaration.parameterDefinitions.limit.description,bundle.payload.parameterDefinitions.limit.description);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `asset-code-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    await activateWithKeyboard(page.getByRole("tab", { name: en ? "About & parameters" : "说明与参数", exact: true }));
    await activateWithKeyboard(page.getByRole("link", { name: en ? "Revision details" : "修订详情", exact: true }));
    await activateWithKeyboard(page
      .getByRole("link", {
        name: en ? "Previous version" : "上一版本",
        exact: true,
      }));
    await page.waitForURL((url: URL) => url.hash.includes(`/versions/1`));
    await activateWithKeyboard(page
      .getByRole("link", {
        name: en ? "Back to list" : "返回列表",
        exact: true,
      }));
    await page
      .getByRole("link", { name: "Travel processing", exact: true })
      .waitFor();
    assert(page.url().includes("kind=script"));
    assert.equal(
      await page
        .getByRole("link", { name: "Daily template", exact: true })
        .count(),
      0,
    );
    await page.goto(
      origin + `/#/recipes?recipe=${template.id}&version=1&tab=code`,
    );
    await page
      .getByRole("heading", { name: "Daily template", exact: true })
      .waitFor();
    assert(page.url().includes(`/recipes/${template.id}/versions/1`));
    const code = page.locator("pre code");
    await code.filter({ hasText: "schema_version: 1" }).waitFor();
    assert.match(await code.innerText(), /groups:\n  - id: daily/);
    assert(await page.locator("pre").evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth));
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({ path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `template-yaml-${lang}.png`), animations: "disabled" });
    await activateWithKeyboard(page.getByRole("button", { name: "JSON", exact: true }));
    assert.match(await code.innerText(), /\n  "schema_version": 1/);

    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    if (
      process.env.PALSPROXY_SCREENSHOT_DIR &&
      process.env.PALSPROXY_DEMO_URL
    ) {
      const demo = await browser.newContext({ viewport: page.viewportSize()! }),
        reference = await demo.newPage();
      await reference.goto(process.env.PALSPROXY_DEMO_URL + "/#/recipes");
      await reference
        .getByRole("heading", { name: "模板库", exact: true })
        .waitFor();
      await reference.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `asset-library-demo-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
      await demo.close();
    }
    await assertAuditSurface(page);
    await page.goto(origin + "/#/recipes");
    await page.getByRole("link", { name: en ? "Upload from your local tools" : "从本地工具上传", exact:true }).click();
    await page
      .getByRole("tabpanel")
      .getByRole("button", {
        name: en ? "Explain a routing script" : "解释脚本和参数的作用",
      })
      .click();
    await page
      .getByRole("tabpanel")
      .getByText(/recipe_id/)
      .waitFor();
    await context.close();
  }
});
