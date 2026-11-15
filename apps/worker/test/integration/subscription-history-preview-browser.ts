import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("historical comparison is read-only, refreshes authorization and hides failed results in both languages", async (t) => {
  const origin = "http://127.0.0.1:18874",
    f = await circleFixture(t, {
      runtime: true,
      origin,
      scriptExecution: true,
    });
  const source = async (name: string) =>
    await (
      await f.request("/sources", "alice", "POST", {
        name,
        kind: "manual",
        nodes: [
          {
            name: "Node",
            protocol: "ss",
            server: "example.invalid",
            port: 443,
            password: "synthetic",
            cipher: "aes-128-gcm",
          },
        ],
      })
    ).json();
  const old = await source("Travel source"),
    current = await source("Daily source"),
    extra = await source("Backup source");
  const recipeResponse = await f.request("/recipes", "alice", "POST", {
    name: "Simple processing",
    bundle: {
      sdk_version: "1",
      target: "clash-meta",
      payload: {
        kind: "script",
        language: "javascript",
        parameterDefinitions: {
          enabled: { type: "boolean", label: "Enabled", default: false },
          label: { type: "string", label: "Label", default: "" },
          limit: { type: "number", label: "Limit", default: 0 },
        },
        source:
          "export default ctx=>({sdk_version:'1',target:'clash-meta',nodes:ctx.nodes.map(n=>({ref:n.ref})),groups:[{id:'main',name:'Proxy',type:'select',members:ctx.nodes.map(n=>({kind:'node',ref:n.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'main'}}]})",
      },
    },
  });
  assert.equal(recipeResponse.status, 201);
  const recipe = await recipeResponse.json();
  const input = {
    name: "Travel configuration",
    script: {
      recipe_id: recipe.id,
      version: 1,
      params: { enabled: false, label: "", limit: 0 },
    },
    target: "clash-meta",
    inputs: [{ source_id: old.id, required: true, selector: { mode: "all" } }, { source_id: extra.id, required: false, selector: { mode: "all" } }],
  };
  const sub = await (
      await f.request("/subscriptions", "alice", "POST", input)
    ).json(),
    path = `/subscriptions/${sub.id}`;
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        {
          ...input,
          name: "Daily configuration",
          script: {
            recipe_id: recipe.id,
            version: 1,
            params: { enabled: true, label: "Daily", limit: 1 },
          },
          inputs: [{ ...input.inputs[0], source_id: current.id }],
        },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const saved = await (await f.request(path, "alice")).json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(10000);
    await f.db
      .prepare("UPDATE sources SET distribution_paused=0 WHERE id IN (?,?)")
      .bind(old.id, extra.id)
      .run();
    await page.goto(origin + `/#/subscriptions/${sub.id}?tab=history`);
    const trigger = page
      .getByRole("button", {
        name: en ? "Compare configuration" : "对比配置",
        exact: true,
      })
      .nth(1);
    await trigger.click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByText(en ? "Configuration validation passed" : "配置校验通过", {
        exact: true,
      })
      .waitFor();
    await dialog.getByText("Travel source", { exact: true }).waitFor();
    await dialog.getByText("Daily source", { exact: true }).waitFor();
    await dialog
      .getByText(en ? "Empty string" : "空字符串", { exact: true })
      .waitFor();
    await dialog.getByText(en ? "False" : "否", { exact: true }).waitFor();
    assert.equal(
      await dialog
        .getByRole("button", {
          name: en ? "Restore this configuration" : "恢复这份配置",
          exact: true,
        })
        .count(),
      1,
    );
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
          `history-comparison-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    assert.equal(
      await dialog.evaluate(
        (el: HTMLElement) => el.scrollWidth > el.clientWidth,
      ),
      false,
    );
    if (en && process.env.PALSPROXY_SCREENSHOT_DIR) {
      await dialog
        .getByText("Empty string", { exact: true })
        .scrollIntoViewIfNeeded();
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          "history-comparison-parameters-en.png",
        ),
        fullPage: false,
        animations: "disabled",
      });
      await dialog.evaluate((el: HTMLElement) => el.scrollTo(0, 0));
    }
    await f.db
      .prepare(
        "UPDATE sources SET distribution_paused=1,revision=revision+1 WHERE id IN (?,?)",
      )
      .bind(old.id, extra.id)
      .run();
    await dialog
      .getByRole("button", {
        name: en ? "Refresh comparison" : "刷新对比",
        exact: true,
      })
      .click();
    await dialog
      .getByText(
        en
          ? "Historical configuration cannot currently be applied"
          : "这份历史配置当前无法应用",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      await dialog
        .getByText(en ? "Configuration validation passed" : "配置校验通过", {
          exact: true,
        })
        .count(),
      0,
    );
    await dialog.getByText(en ? "Unavailable source or node selection" : "来源或节点选择不可用", { exact: true }).nth(1).waitFor();
    assert.equal(await dialog.getByRole("button", { name: en ? "Restore this configuration" : "恢复这份配置", exact: true }).count(), 0);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `history-comparison-blocked-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    await page.route("**/restore-preview", (route: any) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "storage_unavailable",
            message: "Unavailable",
            retryable: true,
            next_action: "retry",
          },
          request_id: crypto.randomUUID(),
        }),
      }),
    );
    await dialog
      .getByRole("button", {
        name: en ? "Refresh comparison" : "刷新对比",
        exact: true,
      })
      .click();
    await dialog.getByRole("alert").waitFor();
    assert.equal(
      await dialog.getByText("Travel source", { exact: true }).count(),
      0,
    );
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.waitForFunction(
      (element: Element) => document.activeElement === element,
      await trigger.elementHandle(),
    );
    await page.unroute("**/restore-preview");
    await trigger.click();
    await dialog
      .getByText(
        en
          ? "Historical configuration cannot currently be applied"
          : "这份历史配置当前无法应用",
        { exact: true },
      )
      .waitFor();
    if (
      process.env.PALSPROXY_DEMO_URL &&
      process.env.PALSPROXY_SCREENSHOT_DIR
    ) {
      const demo = await browser.newContext({ viewport: page.viewportSize()! }),
        reference = await demo.newPage();
      await reference.goto(
        process.env.PALSPROXY_DEMO_URL + "/#/profiles/daily?tab=history",
      );
      await reference
        .getByRole("heading", { name: "更新记录", exact: true })
        .waitFor();
      await reference.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `history-comparison-reference-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
      await demo.close();
    }
    await context.close();
  }
  assert.deepEqual(await (await f.request(path, "alice")).json(), saved);
  assert.equal(
    (await (await f.request(path + "/history", "alice")).json()).items.length,
    2,
  );
  assert.equal(
    await f.db.prepare("SELECT count(*) AS n FROM source_ip_issues").first("n"),
    0,
  );
});
