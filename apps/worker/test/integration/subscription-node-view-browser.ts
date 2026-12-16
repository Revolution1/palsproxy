import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("inventory view survives reload, tabs and editing while real navigation protects drafts", async (t) => {
  const origin = "http://127.0.0.1:18833";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "View source",
      kind: "manual",
      nodes: Array.from({ length: 13 }, (_, index) => ({
        name: "Node " + String(index + 1).padStart(2, "0"),
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic-view-" + index,
      })),
    })
  ).json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en";
    const sub = await (
      await f.request("/subscriptions", "alice", "POST", {
        name: "View " + language,
        target: "clash-meta",
        inputs: [
          { source_id: source.id, required: false, selector: { mode: "all" } },
        ],
      })
    ).json();
    const context = await spaContext(browser, f, origin, language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(origin + `/#/subscriptions/${sub.id}?tab=inputs`);
    const inventory = page.getByRole("region", {
      name: en ? "Subscription nodes" : "订阅节点",
      exact: true,
    });
    await inventory
      .getByText(en ? "All 13 nodes selected" : "已选全部 13 个节点", {
        exact: true,
      })
      .waitFor();
    await inventory
      .getByRole("button", { name: en ? "Next" : "下一页", exact: true })
      .click();
    await page.waitForURL(/node_page=2/);
    await page.reload();
    await inventory
      .getByText("Node 13", { exact: true })
      .first()
      .waitFor({ state: "attached" });
    await page.getByRole("button",{name:en?"More actions":"更多操作",exact:true}).click();
    await page
      .getByRole("menuitem", { name: en ? "Rename" : "重命名", exact: true })
      .click();
    const name = page.getByRole("textbox", {
      name: en ? "Subscription name" : "订阅名称",
      exact: true,
    });
    await name.fill("Unsaved draft");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: en ? "Done" : "完成", exact: true })
      .click();
    await inventory.getByRole("textbox").fill("Node 01");
    await inventory
      .getByRole("button", {
        name: en ? "Filter nodes" : "筛选节点",
        exact: true,
      })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("combobox", { name: en ? "Protocol" : "协议", exact: true })
      .click();
    await page
      .getByRole("option", { name: "Shadowsocks", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: en ? "Done" : "完成", exact: true })
      .click();
    await inventory
      .getByText(en ? "Matching nodes · 1" : "1 个匹配节点", { exact: true })
      .waitFor();
    await page
      .getByText(en ? "Rename to “Unsaved draft”" : "名称改为“Unsaved draft”", {
        exact: true,
      })
      .waitFor();
    assert.equal(await page.getByRole("alertdialog").count(), 0);
    const params = new URLSearchParams(page.url().split("?")[1]);
    assert.equal(params.get("node_q"), "Node 01");
    assert.equal(params.get("node_protocol"), "ss");
    assert.equal(params.has("node_page"), false);
    await inventory.getByRole("button", { name: en ? "Clear filters" : "清除筛选", exact: true }).click();
    await inventory.getByRole("button", { name: en ? "Next" : "下一页", exact: true }).click();
    await page.waitForURL(/node_page=2/);
    await page.goBack();
    await inventory.getByText("Node 01", { exact: true }).first().waitFor({ state: "attached" });
    await page
      .getByText(en ? "Rename to “Unsaved draft”" : "名称改为“Unsaved draft”", {
        exact: true,
      })
      .waitFor();
    assert.equal(await page.getByRole("alertdialog").count(), 0);
    await inventory.getByRole("textbox").fill("Node 01");
    assert.equal(
      (await (await f.request(`/subscriptions/${sub.id}`, "alice")).json())
        .revision,
      1,
    );
    await page.locator('main a[href="#/subscriptions"]').first().click();
    await page.getByRole("alertdialog").waitFor();
    await page
      .getByRole("button", {
        name: en ? "Keep editing" : "继续编辑",
        exact: true,
      })
      .click();
    await page
      .getByText(en ? "Rename to “Unsaved draft”" : "名称改为“Unsaved draft”", {
        exact: true,
      })
      .waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-node-view-${language}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    await page
      .getByRole("button", {
        name: en ? "Discard changes" : "放弃修改",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: en ? "Discard and leave" : "放弃修改并离开",
        exact: true,
      })
      .click();
    await name.waitFor({ state: "hidden" });
    assert.equal(await inventory.getByRole("textbox").inputValue(), "Node 01");
    await page.reload();
    await inventory
      .getByText(en ? "Matching nodes · 1" : "1 个匹配节点", { exact: true })
      .waitFor();
    assert.equal(await inventory.getByRole("textbox").inputValue(), "Node 01");
    await inventory
      .getByRole("button", {
        name: en ? "Clear filters" : "清除筛选",
        exact: true,
      })
      .click();
    await inventory
      .getByText(en ? "All 13 nodes selected" : "已选全部 13 个节点", {
        exact: true,
      })
      .waitFor();
    assert.equal(
      new URLSearchParams(page.url().split("?")[1]).get("tab"),
      "inputs",
    );
    await inventory
      .getByRole("button", { name: en ? "Next" : "下一页", exact: true })
      .click();
    await page.waitForURL(/node_page=2/);
    await page.goBack();
    await inventory
      .getByText("Node 01", { exact: true })
      .first()
      .waitFor({ state: "attached" });
    assert.equal(
      new URLSearchParams(page.url().split("?")[1]).has("node_page"),
      false,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.waitForLoadState("networkidle");
    await context.close();
  }
});
