import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("members choose a script, save a subscription and see its processing mode in both languages", async (t) => {
  const origin = "http://127.0.0.1:18865";
  const f = await circleFixture(t, { runtime: true, scriptExecution: true, origin });
  const source = await f.request("/sources", "alice", "POST", {
    name: "Binding source", kind: "manual",
    nodes: [{ name: "Node", protocol: "ss", server: "example.invalid", port: 443, cipher: "aes-128-gcm", password: "synthetic" },
      { name: "Excluded node", protocol: "ss", server: "other.invalid", port: 443, cipher: "aes-128-gcm", password: "synthetic-other" }],
  });
  assert.equal(source.status, 201);
  const { snapshot_id } = await source.json();
  await f.db.prepare(`UPDATE source_snapshots SET safe_nodes=json_set(safe_nodes,
    '$[0].upstream_groups',json_array('AI'), '$[0].upstream_routes',json_array(json_object('hostname','shared.example','purpose','ai')),
    '$[1].upstream_groups',json_array('Gaming'), '$[1].upstream_routes',json_array(json_object('hostname','shared.example','purpose','gaming')))
    WHERE id=?`).bind(snapshot_id).run();
  const uploaded = await f.request("/recipes", "alice", "POST", {
    name: "My processing",
    bundle: { sdk_version: "1", target: "clash-meta", payload: { kind: "script", language: "javascript",
      source: "export default ctx=>({sdk_version:'1',target:'clash-meta',nodes:ctx.nodes.map(n=>({ref:n.ref})),groups:[{id:'main',name:'Main',type:'select',members:ctx.nodes.map(n=>({kind:'node',ref:n.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'main'}}]})",
    } },
  });
  assert.equal(uploaded.status, 201);
  const script = await uploaded.json();
  const version = await (await f.request("/recipes/" + script.id + "/versions/1", "alice")).json();
  const nextBundle = { ...version.bundle, payload: { ...version.bundle.payload,
    source: "export default ctx=>({sdk_version:'1',target:'clash-meta',nodes:[{ref:ctx.nodes[0].ref,name:'Processed node'}],groups:[{id:'main',name:'Main',type:'select',members:[{kind:'node',ref:ctx.nodes[0].ref}]}],rules:[{type:'MATCH',policy:{kind:'group',id:'main'}}]})" } };
  assert.equal((await f.request("/recipes/" + script.id + "/versions", "alice", "POST", nextBundle, { "If-Match": '"1"' })).status, 201);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang);
    const page = await context.newPage();
    await page.goto(origin + "/#/subscriptions/new");
    await page.getByRole("textbox", { name: en ? "Subscription name" : "订阅名称", exact: true }).fill("Script " + lang);
    await page.getByRole("checkbox", { name: /Binding source/ }).check();
    await page.getByRole("button", { name: en ? "Advanced options" : "高级选项", exact: true }).click();
    await page.getByRole("button", { name: en ? "Choose script" : "选择脚本", exact: true }).click();
    await page.getByRole("button", { name: /My processing/ }).click();
    await page.getByRole("button", { name: en ? "Previous version" : "上一版本", exact: true }).click();
    await page.getByRole("button", { name: en ? "Saved source code" : "已保存的源代码", exact: true }).click();
    const code = page.locator("pre code");
    await code.waitFor({ state: "visible" });
    assert.equal(await code.textContent(), version.bundle.payload.source);
    await page.getByText(en ? "Custom script" : "自定义脚本", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.evaluate(() => window.scrollTo(0, 0));
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({ path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `script-binding-create-${lang}.png`), fullPage: true, animations: "disabled" });
    await page.getByRole("button", { name: en ? "Create subscription" : "创建订阅", exact: true }).click();
    await page.waitForURL(/#\/subscriptions\/[a-f0-9-]+$/);
    const id = page.url().split("/subscriptions/")[1];
    const stored = await (await f.request("/subscriptions/" + id, "alice")).json();
    assert.deepEqual(stored.script, { recipe_id: script.id, version: 1 });
    assert.equal(stored.template, null);
    const controlKey = await f.createKey("alice");
    const controlInput = {name: "API counterpart " + lang, target: stored.target, inputs: stored.inputs, template: stored.template, script: stored.script};
    const controlResponse = await f.request("/subscriptions", controlKey.token, "POST", controlInput);
    assert.equal(controlResponse.status, 201);
    const control = await controlResponse.json();

    await page.getByText(en ? "Custom script" : "自定义脚本", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({ path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `script-binding-overview-${lang}.png`), fullPage: true, animations: "disabled" });
    const oldLink = await (await f.request(`/subscriptions/${id}/link`, "alice")).json();
    await page.getByRole("button", { name: en ? "Advanced settings" : "高级设置", exact: true }).click();
    await page.reload();
    await page.getByRole("button", { name: en ? "Next version" : "下一版本", exact: true }).click();
    const trial = page.waitForResponse((response: any) => response.url().endsWith(`/recipes/${script.id}/versions/2/preview`));
    await page.getByRole("button", { name: en ? "Run recipe test" : "运行编排测试", exact: true }).click();
    assert.equal((await trial).status(), 200);
    await page.getByText(en ? "Preview: Nodes 1 · Groups 1 · Rules 1" : "预览：1 个节点 · 1 个组 · 1 条规则", { exact: true }).waitFor();
    await page.getByRole("button", { name: en ? "View processing details" : "查看处理明细", exact: true }).click();
    await page.getByText(en ? "Excluded from output: Excluded node" : "未纳入输出：Excluded node", { exact: true }).waitFor();
    await page.getByText(en ? "Renamed: Node → Processed node" : "改名：Node → Processed node", { exact: true }).waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({ path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `subscription-processing-diagnostics-${lang}.png`), fullPage: true, animations: "disabled" });
    const unchanged = await (await f.request(`/subscriptions/${id}`, "alice")).json();
    assert.equal(unchanged.revision, stored.revision);
    assert.equal(unchanged.script.version, 1);
    await page.getByRole("combobox", { name: en ? "Preview configuration" : "试运行配置" }).click();
    await page.getByRole("option", { name: en ? "Currently saved configuration" : "当前已保存配置", exact: true }).click();
    assert.equal(await page.getByText(en ? "Preview: Nodes 1 · Groups 1 · Rules 1" : "预览：1 个节点 · 1 个组 · 1 条规则", { exact: true }).count(), 0);
    const savedTrial = page.waitForResponse((response: any) => response.url().endsWith(`/recipes/${script.id}/versions/1/preview`));
    await page.getByRole("button", { name: en ? "Run recipe test" : "运行编排测试", exact: true }).click();
    assert.equal((await savedTrial).status(), 200);
    await page.getByRole("combobox", { name: en ? "Preview configuration" : "试运行配置" }).click();
    await page.getByRole("option", { name: en ? "Unsaved changes" : "未保存修改", exact: true }).click();
    await page.getByRole("link", { name: en ? "Open asset" : "前往资产", exact: true }).click();
    await page.getByRole("alertdialog").waitFor();
    await page.getByRole("button", { name: en ? "Keep editing" : "继续编辑", exact: true }).click();
    await page.getByRole("button", { name: en ? "Saved source code" : "已保存的源代码", exact: true }).click();
    await page.locator("pre code").waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({ path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `subscription-advanced-${lang}.png`), fullPage: true, animations: "disabled" });
    const applied = page.waitForResponse((response: any) => response.url().endsWith(`/subscriptions/${id}`) && response.request().method() === "PUT");
    await page.getByRole("button", { name: en ? "Save and update" : "保存并更新", exact: true }).click();
    assert.equal((await applied).status(), 200);
    const updated = await (await f.request(`/subscriptions/${id}`, "alice")).json();
    assert.equal(updated.script.version, 2);
    assert.deepEqual(updated.inputs, stored.inputs);
    assert.equal(updated.name, stored.name);
    assert.equal(updated.revision, stored.revision + 1);
    const controlBefore = await (await f.request("/subscriptions/" + control.id, controlKey.token)).json();
    const controlUpdate = await f.request("/subscriptions/" + control.id, controlKey.token, "PUT", {...controlInput, script: {recipe_id: script.id, version: 2}}, {"If-Match": JSON.stringify(String(controlBefore.revision))});
    assert.equal(controlUpdate.status, 200, await controlUpdate.clone().text());
    const controlAfter = await (await f.request("/subscriptions/" + control.id, controlKey.token)).json();
    for(const field of ["inputs", "template", "script", "target", "status"]) assert.deepEqual(controlAfter[field], updated[field]);
    const uiPreview = await (await f.request("/subscriptions/" + id + "/configuration-preview", "alice", "POST", {})).json();
    const keyPreview = await (await f.request("/subscriptions/" + control.id + "/configuration-preview", controlKey.token, "POST", {})).json();
    assert.equal(keyPreview.subscription_id, control.id);
    assert.equal(uiPreview.subscription_id, id);
    for(const field of ["revision", "target", "format", "redacted", "distribution_checked", "yaml", "omitted"]) assert.deepEqual(keyPreview[field], uiPreview[field]);

    assert.equal((await (await f.request(`/subscriptions/${id}/link`, "alice")).json()).url, oldLink.url);
    await page.getByRole("button", { name: en ? "No personal script" : "不使用个人脚本", exact: true }).click();
    const builtinTrial = page.waitForResponse((response: any) => response.url().endsWith("/subscriptions/preview"));
    await page.getByRole("button", { name: en ? "Run recipe test" : "运行编排测试", exact: true }).click();
    assert.equal((await builtinTrial).status(), 200);
    await page.getByText(en ? "Sources suggest different purposes. Set a personal rule to choose the route." : "来源建议的用途不同。可用个人规则指定线路。", { exact: true }).waitFor();
    await page.getByText("shared.example", { exact: true }).waitFor();
    await page.getByText("PalsProxy · select", { exact: true }).waitFor();
    assert.equal((await (await f.request(`/subscriptions/${id}`, "alice")).json()).script.version, 2);
    await page.evaluate(() => window.scrollTo(0, 0));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({ path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `subscription-builtin-preview-${lang}.png`), fullPage: true, animations: "disabled" });
    const cleared = page.waitForResponse((response: any) => response.url().endsWith(`/subscriptions/${id}`) && response.request().method() === "PUT");
    await page.getByRole("button", { name: en ? "Save and update" : "保存并更新", exact: true }).click();
    assert.equal((await cleared).status(), 200);
    assert.equal((await (await f.request(`/subscriptions/${id}`, "alice")).json()).script, null);
    assert.equal((await f.dispatch(oldLink.url, { method: "GET", headers: {} })).status, 200);
    await context.close();
  }
});
