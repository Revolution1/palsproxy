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
    // Subscription details use a read-only POST to preview routing. The list
    // and its format picker must still perform no writes or preview requests.
    const previewPath = "/api/v1/subscriptions/preview";
    const nonReads: string[] = [];
    page.on("request", (request: any) => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith("/api/") && request.method() !== "GET")
        nonReads.push(request.method() + " " + path.replace(/[0-9a-f-]{36}/g, ":id"));
    });
    await page.goto(origin + "/#/subscriptions");
    await page.getByText(en ? "Subscriptions · 3" : "共 3 份订阅", {exact: true}).waitFor();
    const listTitle = en ? "My subscriptions" : "我的订阅";
    const trail = page.getByRole("navigation", {name: en ? "Breadcrumb" : "面包屑导航"});
    const current = trail.locator('[aria-current="page"]');
    assert.equal(await current.innerText(), listTitle);
    assert.ok((await page.title()).startsWith(listTitle + " · "));
    const firstRow = page.getByRole("article").first();
    const actions = firstRow.getByRole("combobox")
      .or(firstRow.getByRole("button", {name: en ? "Copy link" : "复制链接", exact: true}))
      .or(firstRow.getByRole("link", {name: en ? "Details" : "详情", exact: true}))
      .or(firstRow.getByRole("button", {name: /Actions for|更多操作/i}));
    const positions = await actions.evaluateAll((elements: Element[]) =>
      elements.map(element => Math.round(element.getBoundingClientRect().y)));
    assert.equal(positions.length, 4);
    assert.equal(new Set(positions.slice(1)).size, 1, "subscription buttons share a row");
    if (page.viewportSize()!.width < 450)
      assert.ok(positions[0] < positions[1], "narrow screens stack the format above the buttons");
    else assert.equal(positions[0], positions[1], "desktop format aligns with the buttons");
    const status = page.getByRole("combobox", {name: en ? "Subscription status" : "订阅状态", exact: true});
    await status.click();
    await page.getByRole("option", {name: en ? "Paused" : "已暂停", exact: true}).click();
    await page.getByText(en ? "Subscriptions · 1" : "共 1 份订阅", {exact: true}).waitFor();
    assert.equal(await page.locator("article").count(), 1);
    assert.ok(page.url().includes("status=paused"));
    await page.reload();
    await page.getByRole("link", {name: "Travel", exact: true}).waitFor();
    assert.deepEqual(nonReads, []);
    const preview = page.waitForRequest(origin + previewPath);
    await page.getByRole("link", {name: "Travel", exact: true}).click();
    await preview;
    await page.getByRole("heading", {name: "Travel", exact: true}).waitFor();
    assert.equal(await current.innerText(), "Travel");
    assert.ok((await page.title()).startsWith("Travel · " + listTitle + " · "));
    const parent = trail.getByRole("link", {name: listTitle, exact: true});
    assert.equal(await parent.getAttribute("href"), "#/subscriptions?status=paused");
    await page.goBack();
    await page.getByText(en ? "Subscriptions · 1" : "共 1 份订阅", {exact: true}).waitFor();
    const search = page.getByRole("textbox", {name: en ? "Search subscription names" : "搜索订阅名称", exact: true});
    await search.fill("Daily");
    await page.getByText(en ? "Subscriptions · 0" : "共 0 份订阅", {exact: true}).waitFor();
    await page.getByRole("button", {name: en ? "Clear filters" : "清除筛选", exact: true}).click();
    await page.getByText(en ? "Subscriptions · 3" : "共 3 份订阅", {exact: true}).waitFor();
    // Format belongs to a single link. It must not narrow the subscription list.
    const work = page.getByRole("article").filter({has: page.getByRole("link", {name:"Work", exact:true})});
    const format = work.getByRole("combobox", { name: en ? "Output format" : "输出格式", exact: true });
    await format.click();
    await page.getByRole("option", {name: "Surge", exact: true}).click();
    await format.getByText("Surge", {exact:true}).waitFor();
    assert.equal(await page.getByRole("article").count(), 3);
    assert.ok(!page.url().includes("target="));
    await status.click();
    await page.getByRole("option", {name: en ? "Active" : "已启用", exact: true}).click();
    await page.waitForURL(/status=active/);
    await search.fill("WORK");
    await page.getByText(en ? "Subscriptions · 1" : "共 1 份订阅", {exact: true}).waitFor();
    await page.getByRole("link", {name: "Work", exact: true}).waitFor();
    assert.ok(page.url().includes("status=active"));
    assert.equal(await page.locator("time").count(), 1);
    const count = work.locator("strong");
    assert.equal(await count.innerText(), "3", "base output count is distinct from the one source");
    await page.waitForLoadState("networkidle");
    assert.deepEqual(nonReads, ["POST " + previewPath]);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.PALSPROXY_SCREENSHOT_DIR) await page.screenshot({path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `subscription-filter-${language}.png`), fullPage: true});
    const saved = await (await f.request("/subscriptions/" + ids[2], "alice")).json();
    await f.db.prepare("UPDATE subscriptions SET base_node_count=NULL,base_generated_at=NULL WHERE id=?").bind(ids[2]).run();
    await page.reload();
    await page.getByRole("link", {name: "Work", exact: true}).waitFor();
    assert.equal(await count.innerText(), "—", "legacy subscriptions keep an unknown count");
    await f.db.prepare("UPDATE subscriptions SET base_node_count=?,base_generated_at=? WHERE id=?").bind(saved.base_node_count, saved.base_generated_at, ids[2]).run();
    await page.waitForLoadState("networkidle");
    await work.getByRole("link", {name: en ? "Details" : "详情", exact: true}).click();
    await page.getByRole("heading", {name: "Work", exact: true}).waitFor();
    await parent.click();
    await page.getByText(en ? "Subscriptions · 1" : "共 1 份订阅", {exact: true}).waitFor();
    assert.equal(await search.inputValue(), "WORK");
    assert.ok(page.url().includes("status=active"));
    assert.equal(await current.innerText(), listTitle);
    await context.close();
  }
});
