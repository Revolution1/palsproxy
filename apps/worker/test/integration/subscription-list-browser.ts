import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("subscription filters use server results and survive reload and browser navigation", async (t) => {
  const origin = "http://127.0.0.1:18819";
  const f = await circleFixture(t, {runtime: true, origin});
  const source = await (await f.request("/sources", "alice", "POST", {name: "List source", kind: "manual", nodes: ["A", "B", "C"].map(name => ({name, protocol: "ss", server: "example.invalid", port: 443, cipher: "aes-128-gcm", password: "synthetic-" + name}))})).json();
  const ids: string[] = [];
  for (const name of ["Daily", "Travel", "Work"]) {
    const response = await f.request("/subscriptions", "alice", "POST", {name, target: "clash-meta", inputs: [{source_id: source.id, required: true, selector: {mode: "all"}}]});
    assert.equal(response.status, 201);
    ids.push((await response.json()).id);
  }
  assert.equal((await f.request(`/subscriptions/${ids[1]}/status`, "alice", "PUT", {status: "paused"}, {"If-Match": '"1"'})).status, 200);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en";
    const context = await spaContext(browser, f, origin, language);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    let writes = 0;
    page.on("request", (request: any) => { if (request.url().includes("/api/") && request.method() !== "GET") writes++; });
    await page.goto(origin + "/#/subscriptions");
    await page.getByText(en ? "Subscriptions · 3" : "共 3 份订阅", {exact: true}).waitFor();
    const status = page.getByRole("combobox", {name: en ? "Subscription status" : "订阅状态", exact: true});
    await status.click();
    await page.getByRole("option", {name: en ? "Paused" : "已暂停", exact: true}).click();
    await page.getByText(en ? "Subscriptions · 1" : "共 1 份订阅", {exact: true}).waitFor();
    assert.equal(await page.locator("article").count(), 1);
    assert.ok(page.url().includes("status=paused"));
    await page.reload();
    await page.getByRole("link", {name: "Travel", exact: true}).waitFor();
    await page.getByRole("link", {name: "Travel", exact: true}).click();
    await page.getByRole("heading", {name: "Travel", exact: true}).waitFor();
    await page.goBack();
    await page.getByText(en ? "Subscriptions · 1" : "共 1 份订阅", {exact: true}).waitFor();
    const search = page.getByRole("textbox", {name: en ? "Search subscription names" : "搜索订阅名称", exact: true});
    await search.fill("Daily");
    await page.getByText(en ? "Subscriptions · 0" : "共 0 份订阅", {exact: true}).waitFor();
    await page.getByRole("button", {name: en ? "Clear filters" : "清除筛选", exact: true}).click();
    await page.getByText(en ? "Subscriptions · 3" : "共 3 份订阅", {exact: true}).waitFor();
    await page.getByRole("combobox", {name: en ? "Client" : "客户端", exact: true}).click();
    await page.getByRole("option", {name: "Mihomo (Clash Meta)", exact: true}).click();
    await page.waitForURL(/target=clash-meta/);
    await search.fill("WORK");
    await page.getByText(en ? "Subscriptions · 1" : "共 1 份订阅", {exact: true}).waitFor();
    await page.getByRole("link", {name: "Work", exact: true}).waitFor();
    assert.ok(page.url().includes("target=clash-meta"));
    assert.equal(await page.locator("time").count(), 1);
    const count = page.locator(".subscription-summary > div").first().locator("strong");
    assert.equal(await count.innerText(), "3", "base output count is distinct from the one source");
    assert.equal(writes, 0);
    await page.waitForLoadState("networkidle");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.PALSPROXY_SCREENSHOT_DIR) await page.screenshot({path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `subscription-filter-${language}.png`), fullPage: true});
    const saved = await (await f.request("/subscriptions/" + ids[2], "alice")).json();
    await f.db.prepare("UPDATE subscriptions SET base_node_count=NULL,base_generated_at=NULL WHERE id=?").bind(ids[2]).run();
    await page.reload();
    await page.getByRole("link", {name: "Work", exact: true}).waitFor();
    assert.equal(await count.innerText(), "—", "legacy subscriptions keep an unknown count");
    await f.db.prepare("UPDATE subscriptions SET base_node_count=?,base_generated_at=? WHERE id=?").bind(saved.base_node_count, saved.base_generated_at, ids[2]).run();
    await page.waitForLoadState("networkidle");
    await context.close();
  }
});
