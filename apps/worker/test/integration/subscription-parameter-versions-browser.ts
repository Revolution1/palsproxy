import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("version changes preserve incompatible parameters, explain constraints and recover without altering live configuration", async (t) => {
  const origin = "http://127.0.0.1:18868";
  const f = await circleFixture(t, {
    runtime: true,
    scriptExecution: true,
    origin,
  });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Version source",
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
  const code =
    "export default ctx=>({sdk_version:'1',target:'clash-meta',nodes:ctx.nodes.map(n=>({ref:n.ref})),groups:[{id:'main',name:String(ctx.params.label),type:'select',members:ctx.nodes.map(n=>({kind:'node',ref:n.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'main'}}]})";
  const bundle = {
    sdk_version: "1",
    target: "clash-meta",
    payload: {
      kind: "script",
      language: "javascript",
      source: code,
      parameterDefinitions: {
        label: { type: "string", label: "Group name", required: true },
        obsolete: { type: "string", label: "Old option" },
      },
    },
  };
  const recipe = await (
    await f.request("/recipes", "alice", "POST", {
      name: "Changing parameters",
      bundle,
    })
  ).json();
  const next = {
    ...bundle,
    payload: {
      ...bundle.payload,
      parameterDefinitions: {
        label: {
          type: "number",
          label: "Group name",
          integer: true,
          minimum: 1,
          maximum: 10,
        },
        enabled: { type: "boolean", label: "Enabled", required: true },
      },
    },
  };
  const append = await f.request(
    `/recipes/${recipe.id}/versions`,
    "alice",
    "POST",
    next,
    { "If-Match": '"1"' },
  );
  assert.equal(append.status, 201);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const created = await f.request("/subscriptions", "alice", "POST", {
      name: "Version recovery " + lang,
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
      script: {
        recipe_id: recipe.id,
        version: 1,
        params: { label: "Original group", obsolete: "Keep until confirmed" },
      },
    });
    assert.equal(created.status, 201, await created.clone().text());
    const subscription = await created.json();
    const read = async () =>
      (await f.request(`/subscriptions/${subscription.id}`, "alice")).json();
    const context = await spaContext(browser, f, origin, lang);
    const page = await context.newPage();
    await page.goto(
      origin + `/#/subscriptions/${subscription.id}?tab=advanced`,
    );
    await page.getByRole("button", {name:en?"Versions and source":"版本与源码"}).click();
    await page
      .getByRole("button", {
        name: en ? "Next version" : "下一版本",
        exact: true,
      })
      .click();
    const field = page.getByRole("textbox", {
      name: "Group name",
      exact: true,
    });
    await page
      .getByText(en ? "Integer · 1 to 10" : "整数 · 1 至 10", { exact: true })
      .waitFor();
    assert.equal(await field.inputValue(), "Original group");
    assert.equal(await field.getAttribute("aria-invalid"), "true");
    await page
      .getByRole("button", {
        name: en ? "Remove obsolete parameters" : "移除失效参数",
        exact: true,
      })
      .waitFor();
    const trial = page.waitForResponse((r: any) =>
      r.url().endsWith(`/recipes/${recipe.id}/versions/2/preview`),
    );
    await page
      .getByRole("button", {
        name: en ? "Preview routing" : "预览分流结果",
        exact: true,
      })
      .click();
    assert.equal((await trial).status(), 400);
    const failedSave = page.waitForResponse(
      (r: any) =>
        r.url().endsWith(`/subscriptions/${subscription.id}`) &&
        r.request().method() === "PUT",
    );
    await page
      .getByRole("button", {
        name: en ? "Save and update" : "保存并更新",
        exact: true,
      })
      .click();
    assert.equal((await failedSave).status(), 400);
    assert.deepEqual(await read(), subscription);
    if (process.env.PALSPROXY_SCREENSHOT_DIR) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `parameter-version-invalid-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    }
    await page
      .getByRole("button", {
        name: en ? "Previous version" : "上一版本",
        exact: true,
      })
      .click();
    assert.equal(
      await page
        .getByRole("textbox", { name: "Old option", exact: true })
        .inputValue(),
      "Keep until confirmed",
    );
    await page
      .getByRole("button", {
        name: en ? "Next version" : "下一版本",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: en ? "Remove obsolete parameters" : "移除失效参数",
        exact: true,
      })
      .click();
    assert.equal(await field.inputValue(), "Original group");
    await field.fill("4");
    const enabled=page.getByRole("checkbox",{name:/Enabled/});
    await enabled.click();
    await enabled.uncheck();
    const good = page.waitForResponse((r: any) =>
      r.url().endsWith(`/recipes/${recipe.id}/versions/2/preview`),
    );
    await page
      .getByRole("button", {
        name: en ? "Preview routing" : "预览分流结果",
        exact: true,
      })
      .click();
    assert.equal((await good).status(), 200);
    await page
      .getByRole("heading", { name: "4 · select", exact: true })
      .waitFor();
    const save = page.waitForResponse(
      (r: any) =>
        r.url().endsWith(`/subscriptions/${subscription.id}`) &&
        r.request().method() === "PUT",
    );
    await page
      .getByRole("button", {
        name: en ? "Save and update" : "保存并更新",
        exact: true,
      })
      .click();
    assert.equal((await save).status(), 200);
    assert.deepEqual((await read()).script, {
      recipe_id: recipe.id,
      version: 2,
      params: { label: 4, enabled: false },
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await context.close();
  }
});
