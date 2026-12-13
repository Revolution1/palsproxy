import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("built-in examples can be inspected, copied privately and tested in both languages", async (t) => {
  const origin = "http://127.0.0.1:18881",
    f = await circleFixture(t, {
      runtime: true,
      scriptExecution: true,
      origin,
    });
  const source = await f.request("/sources", "alice", "POST", {
    name: "Builtin test candidates",
    kind: "manual",
    nodes: [
      {
        name: "Tokyo",
        protocol: "ss",
        server: "test.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic",
      },
    ],
  });
  assert.equal(source.status, 201);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    const shot = async (label: string) => {
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `asset-builtins-${label}-${lang}.png`,
          ),
          fullPage: false,
          animations: "disabled",
        });
    };
    await page.goto(origin + "/#/recipes");
    await page
      .getByRole("tab", {
        name: en ? "Built-in examples" : "内置示例",
        exact: true,
      })
      .click();
    await page
      .getByRole("link", {
        name: en ? "Select from all nodes" : "全部节点手动选择",
        exact: true,
      })
      .waitFor();
    await shot("catalog");
    await page
      .getByRole("tab", { name: en ? "Scripts" : "处理脚本", exact: true })
      .click();
    await page
      .getByRole("link", {
        name: en ? "Filter nodes by name" : "按名称筛选节点",
        exact: true,
      })
      .waitFor();
    await page.getByRole("link",{name:en ? "Select from all nodes" : "全部节点手动选择",exact:true}).waitFor({state:"hidden"});
    assert.equal(
      await page
        .getByRole("link", {
          name: en ? "Select from all nodes" : "全部节点手动选择",
          exact: true,
        })
        .count(),
      0,
    );
    await page.reload();
    await page
      .getByRole("link", {
        name: en ? "Filter nodes by name" : "按名称筛选节点",
        exact: true,
      })
      .click();
    await page.locator("pre").filter({ hasText: "export default" }).waitFor();
    assert.equal(await page.getByRole("textbox").count(), 0);
    await shot("detail");
    let failRead = true;
    const detailEndpoint = origin + '/api/v1/builtin-recipes/name-filter/versions/1';
    await context.route(detailEndpoint, async (route:any) => {
      if (failRead) await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'internal_error',message:'Temporary failure',retryable:true}})});
      else await route.fallback();
    });
    await page.reload();await page.getByRole('alert').waitFor();
    assert.equal(await page.getByRole('button',{name:en?'Copy to my library':'复制到我的资产',exact:true}).count(),0);
    await shot('read-error');failRead=false;
    await page.getByRole('button',{name:en?'Check again':'重新检查',exact:true}).click();
    await page.locator('pre').filter({hasText:'export default'}).waitFor();
    const copy = page.getByRole("button", {
      name: en ? "Copy to my library" : "复制到我的资产",
      exact: true,
    });
    await copy.click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true })
      .click();
    assert.equal(await page.getByRole("dialog").count(), 0);
    await copy.click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByLabel(en ? "Copy name" : "副本名称", { exact: true })
      .fill("Builtin copy " + lang);
    await shot("copy");
    await dialog
      .getByRole("button", {
        name: en ? "Copy to my library" : "复制到我的资产",
        exact: true,
      })
      .click();
    await page
      .getByRole("heading", { name: "Builtin copy " + lang, exact: true })
      .waitFor();
    await page
      .getByText(en ? "Only you can access this asset" : "仅自己可见", {
        exact: true,
      })
      .waitFor();
    await page
      .getByRole("tab", { name: en ? "Test" : "试运行", exact: true })
      .click();
    await page
      .getByRole("checkbox", { name: "Builtin test candidates", exact: true })
      .check();
    await page
      .getByRole("button", {
        name: en ? "Preview routing" : "预览分流结果",
        exact: true,
      })
      .click();
    await page
      .getByText(en ? "Output · 1" : "输出 · 1", { exact: true })
      .waitFor();
    await shot("test");
    assert.equal(
      await f.db.prepare("SELECT COUNT(*) n FROM subscriptions").first("n"),
      0,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    if (
      process.env.PALSPROXY_DEMO_URL &&
      process.env.PALSPROXY_SCREENSHOT_DIR
    ) {
      const demo = await browser.newContext({ viewport: page.viewportSize()! }),
        reference = await demo.newPage();
      await reference.goto(process.env.PALSPROXY_DEMO_URL + "/#/recipes");
      await reference
        .getByRole("heading", { name: "分流方案库", exact: true })
        .waitFor();
      await reference.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `asset-builtins-demo-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
      await demo.close();
    }
    await context.close();
  }
});
