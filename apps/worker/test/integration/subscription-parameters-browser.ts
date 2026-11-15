import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("saved independent parameters reach browser trials without applying changes", async (t) => {
  const origin = "http://127.0.0.1:18867";
  const f = await circleFixture(t, {
    runtime: true,
    scriptExecution: true,
    origin,
  });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Parameter source",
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
  const script = await (
    await f.request("/recipes", "alice", "POST", {
      name: "Parameterized script",
      bundle: {
        sdk_version: "1",
        target: "clash-meta",
        payload: {
          kind: "script",
          language: "javascript",
          parameterDefinitions: {
            label: {
              type: "string",
              label: "Group name",
              default: "Default group",
            },
            enabled: { type: "boolean", label: "Enabled", default: false },
            mode: {
              type: "string",
              label: "Mode",
              enum: ["", "custom"],
              default: "",
            },
          },
          source:
            "export default ctx=>({sdk_version:'1',target:'clash-meta',nodes:ctx.nodes.map(n=>({ref:n.ref})),groups:[{id:'main',name:ctx.params.label,type:'select',members:ctx.nodes.map(n=>({kind:'node',ref:n.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'main'}}]})",
        },
      },
    })
  ).json();
  const template = await (
    await f.request("/recipes", "alice", "POST", {
      name: "Parameterized template",
      bundle: {
        sdk_version: "1",
        target: "clash-meta",
        payload: {
          kind: "template",
          format: "json",
          parameterDefinitions: {
            port: { type: "number", label: "Port", default: 7894 },
          },
          source: JSON.stringify({
            schema_version: 2,
            base: {},
            parameter_bindings: { "mixed-port": "port" },
            bindings: {
              nodes: "script.nodes",
              groups: "script.groups",
              rules: "script.rules",
            },
          }),
        },
      },
    })
  ).json();
  const created = await f.request("/subscriptions", "alice", "POST", {
    name: "Saved parameter example",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
    template: { recipe_id: template.id, version: 1, params: { port: 7902 } },
    script: {
      recipe_id: script.id,
      version: 1,
      params: { label: "Saved group" },
    },
  });
  assert.equal(created.status, 201, await created.clone().text());
  const subscription = await created.json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const previous = await (
      await f.request(`/subscriptions/${subscription.id}`, "alice")
    ).json();
    const restore = await f.request(
      `/subscriptions/${subscription.id}`,
      "alice",
      "PUT",
      {
        name: subscription.name,
        target: subscription.target,
        inputs: subscription.inputs,
        template: subscription.template,
        script: subscription.script,
      },
      { "If-Match": JSON.stringify(String(previous.revision)) },
    );
    assert.equal(restore.status, 200);
    const baseline = await (
      await f.request(`/subscriptions/${subscription.id}`, "alice")
    ).json();
    const context = await spaContext(browser, f, origin, lang);
    const page = await context.newPage();
    await page.goto(
      origin + `/#/subscriptions/${subscription.id}?tab=advanced`,
    );
    const responsePromise = page.waitForResponse((response: any) =>
      response.url().endsWith(`/recipes/${template.id}/versions/1/preview`),
    );
    await page
      .getByRole("button", {
        name: lang === "en" ? "Run recipe test" : "运行编排测试",
        exact: true,
      })
      .click();
    const response = await responsePromise;
    assert.equal(response.status(), 200);
    const payload = response.request().postDataJSON();
    assert.deepEqual(payload.params, { port: 7902 });
    assert.deepEqual(payload.script_params, { label: "Saved group" });
    assert.deepEqual(payload.script, { recipe_id: script.id, version: 1 });
    await page
      .getByRole("heading", { name: "Saved group · select", exact: true })
      .waitFor();
    assert.equal((await response.json()).settings["mixed-port"], 7902);
    assert.deepEqual(
      await (
        await f.request(`/subscriptions/${subscription.id}`, "alice")
      ).json(),
      baseline,
    );
    await page.getByRole("textbox", { name: "Port", exact: true }).fill("-");
    assert.equal(
      await page
        .getByRole("textbox", { name: "Port", exact: true })
        .getAttribute("aria-invalid"),
      "true",
    );
    const invalidTrial = page.waitForResponse((response: any) =>
      response.url().endsWith(`/recipes/${template.id}/versions/1/preview`),
    );
    await page
      .getByRole("button", {
        name: lang === "en" ? "Run recipe test" : "运行编排测试",
        exact: true,
      })
      .click();
    assert.equal((await invalidTrial).status(), 400);
    await page.getByRole("textbox", { name: "Port", exact: true }).fill("7903");
    await page.getByLabel(lang === "en" ? "Source 1 alias" : "来源 1 别名", {exact:true}).fill("daily");
    await page.getByRole("combobox", { name: "Enabled", exact: true }).click();
    await page
      .getByRole("option", { name: lang === "en" ? "Yes" : "是", exact: true })
      .click();
    await page.getByRole("combobox", { name: "Mode", exact: true }).click();
    await page.getByRole("option", { name: "custom", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Group name", exact: true })
      .fill("Edited group");
    assert.equal(
      await page
        .getByRole("heading", { name: "Saved group · select", exact: true })
        .count(),
      0,
    );
    const editedTrial = page.waitForResponse((response: any) =>
      response.url().endsWith(`/recipes/${template.id}/versions/1/preview`),
    );
    await page
      .getByRole("button", {
        name: lang === "en" ? "Run recipe test" : "运行编排测试",
        exact: true,
      })
      .click();
    const draftTrial = await editedTrial;
    assert.equal(draftTrial.status(), 200);
    assert.equal(draftTrial.request().postDataJSON().inputs[0].source_alias, "daily");
    await page
      .getByRole("heading", { name: "Edited group · select", exact: true })
      .waitFor();
    assert.equal(
      (
        await (
          await f.request(`/subscriptions/${subscription.id}`, "alice")
        ).json()
      ).revision,
      baseline.revision,
    );
    const saved = page.waitForResponse(
      (response: any) =>
        response.url().endsWith(`/subscriptions/${subscription.id}`) &&
        response.request().method() === "PUT",
    );
    await page
      .getByRole("button", {
        name: lang === "en" ? "Save and update" : "保存并更新",
        exact: true,
      })
      .click();
    assert.equal((await saved).status(), 200);
    const applied = await (
      await f.request(`/subscriptions/${subscription.id}`, "alice")
    ).json();
    assert.deepEqual(applied.template.params, { port: 7903 });
    assert.equal(applied.inputs[0].source_alias, "daily");
    assert.deepEqual(applied.script.params, {
      label: "Edited group",
      enabled: true,
      mode: "custom",
    });
    const link = await (
      await f.request(`/subscriptions/${subscription.id}/link`, "alice")
    ).json();
    const config = await (
      await f.dispatch(link.url, { method: "GET", headers: {} })
    ).text();
    assert(
      config.includes("mixed-port: 7903") && config.includes("Edited group"),
    );
    await page.reload();
    const savedAlias = page.getByLabel(lang === "en" ? "Source 1 alias" : "来源 1 别名", {exact:true});
    await savedAlias.waitFor();
    assert.equal(await savedAlias.inputValue(), "daily");
    await page
      .getByRole("button", {
        name: lang === "en" ? "Reset Port" : "重置 Port",
        exact: true,
      })
      .click();
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll("input")).some(
        (input) => input.value === "7894",
      ),
    );
    assert.equal(
      await page
        .getByRole("textbox", { name: "Port", exact: true })
        .inputValue(),
      "7894",
    );
    assert.deepEqual(
      (
        await (
          await f.request(`/subscriptions/${subscription.id}`, "alice")
        ).json()
      ).template.params,
      { port: 7903 },
    );
    await page
      .getByRole("region", {
        name: lang === "en" ? "Review changes" : "保存前检查",
        exact: true,
      })
      .getByText(
        lang === "en" ? "Change processing parameters" : "调整处理参数",
        { exact: true },
      )
      .waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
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
          `subscription-saved-parameters-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    const assetPage = await context.newPage();
    await assetPage.goto(origin + `/#/recipes?recipe=${script.id}&version=1`);
    await assetPage.getByRole("tab",{name:lang==="en"?"Test":"试运行",exact:true}).click();
    await assetPage
      .getByRole("checkbox", { name: "Parameter source", exact: true })
      .check();
    await assetPage
      .getByRole("textbox", { name: "Group name", exact: true })
      .fill("Asset trial");
    await assetPage.getByRole("tab",{name:lang==="en"?"Read-only code":"只读代码",exact:true}).click();
    await assetPage.getByRole("tab",{name:lang==="en"?"Test":"试运行",exact:true}).click();
    assert.equal(await assetPage.getByRole("textbox",{name:"Group name",exact:true}).inputValue(),"Asset trial");
    const assetResponse = assetPage.waitForResponse((response: any) =>
      response.url().endsWith(`/recipes/${script.id}/versions/1/preview`),
    );
    await assetPage
      .getByRole("button", {
        name: lang === "en" ? "Run recipe test" : "运行编排测试",
        exact: true,
      })
      .click();
    assert.equal((await assetResponse).status(), 200);
    await assetPage
      .getByRole("heading", { name: "Asset trial · select", exact: true })
      .waitFor();
    assert.equal(
      (
        await (
          await f.request(`/subscriptions/${subscription.id}`, "alice")
        ).json()
      ).revision,
      applied.revision,
    );
    await context.close();
  }
});
