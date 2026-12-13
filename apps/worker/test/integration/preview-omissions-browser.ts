import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("preview explains skipped optional sources without revealing inaccessible source names", async (t) => {
  const origin = "http://127.0.0.1:18866";
  const f = await circleFixture(t, { runtime: true, origin });
  const source = await (await f.request("/sources", "alice", "POST", {
    name: "Available source", kind: "manual",
    nodes: [{ name: "Node", protocol: "ss", server: "example.invalid", port: 443, cipher: "aes-128-gcm", password: "synthetic" }],
  })).json();
  const privateSource = await (await f.request("/sources", "bob", "POST", {
    name: "PRIVATE NAME MUST NOT APPEAR", kind: "manual",
    sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
    nodes: [{ name: "Secret node", protocol: "ss", server: "private.invalid", port: 443, cipher: "aes-128-gcm", password: "synthetic-private" }],
  })).json();
  const subscription = await (await f.request("/subscriptions", "alice", "POST", {
    name: "Optional input", target: "clash-meta", inputs: [source.id, privateSource.id].map((source_id) => ({source_id, required: false, selector: {mode: "all"}})),
  })).json();
  assert.ok(subscription.id);
  await f.db.prepare("UPDATE sources SET visibility='private',revision=revision+1 WHERE id=?").bind(privateSource.id).run();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang);
    const page = await context.newPage();
    await page.goto(origin + "/#/subscriptions/" + subscription.id + "?tab=advanced");
    await page.getByRole("button", {name: en ? "Preview routing" : "预览分流结果", exact: true}).click();
    const diagnostics = page.getByRole("region", {name: en ? "Processing result" : "本次处理结果"});
    await diagnostics.getByText(en ? "Source 2" : "来源 2", {exact:true}).waitFor();
    await diagnostics.getByText(en ? "Skipped optional sources · 1" : "未参与的可选来源 · 1", {exact:true}).waitFor();
    assert.equal(await diagnostics.getByRole("link").count(), 0);
    assert.equal(await page.getByText("PRIVATE NAME MUST NOT APPEAR", {exact:true}).count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await diagnostics.scrollIntoViewIfNeeded();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `preview-omissions-${lang}.png`), animations:"disabled"});
    assert.equal((await (await f.request(`/subscriptions/${subscription.id}`, "alice")).json()).revision, 1);
    await context.close();
  }
});
