import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("owners label nodes then members select region and tag rules in both languages", async (t) => {
  const origin = "http://127.0.0.1:18832";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en";
    const source = await (
      await f.request("/sources", "alice", "POST", {
        name: "Regional source " + language,
        kind: "manual",
        nodes: ["Tokyo", "Singapore 01", "Unlabelled"].map((name) => ({
          name,
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic-" + name + language,
        })),
      })
    ).json();
    const context = await spaContext(browser, f, origin, language);
    const page = await context.newPage();
    if (en) await page.setViewportSize({ width: 390, height: 844 });
    page.setDefaultTimeout(15000);
    const screenshot = async (name: string) => {
      if (!process.env.PALSPROXY_SCREENSHOT_DIR) return;
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `${name}-${language}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    };
    await page.goto(origin + `/#/sources/${source.id}?tab=nodes`);
    await page.getByText(en ? "(from name)" : "（名称推断）", { exact: true }).first().waitFor();
    await screenshot("automatic-region");
    await page
      .getByRole("button", {
        name: en ? "Edit labels for Tokyo" : "编辑Tokyo的标注",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("textbox", {
        name: en ? "Region code" : "地区代码",
        exact: true,
      })
      .fill("jp");
    await dialog
      .getByRole("textbox", { name: en ? "Tags" : "标签", exact: true })
      .fill("fast\ntravel");
    await screenshot("node-metadata-editor");
    await dialog.getByRole("button",{name:en?"Save":"保存",exact:true}).click();
    await dialog.waitFor({state:"hidden"});
    await page.getByRole("button",{name:en?"Blocked destinations for Tokyo":"设置 Tokyo 的禁用目标", exact:true}).click();
    await dialog
      .getByRole("textbox", { name: en ? "Blocked destinations" : "禁止使用此节点的目标", exact: true })
      .fill("AI.EXAMPLE\n.Corp.Example\n192.0.2.0/24\n2001:db8::/32");
    await screenshot("node-restrictions");
    await dialog
      .getByRole("button", { name: en ? "Save" : "保存", exact: true })
      .click();
    await dialog.waitFor({ state: "hidden" });
    const saved = await (
      await f.request(`/sources/${source.id}`, "alice")
    ).json();
    assert.deepEqual(saved.nodes[0].metadata, {
      region: "JP",
      tags: ["fast", "travel"],
      blocked_hostnames: ["ai.example", ".corp.example", "192.0.2.0/24", "2001:db8::/32"],
    });
    const sub = await (
      await f.request("/subscriptions", "alice", "POST", {
        name: "Regional",
        target: "clash-meta",
        inputs: [
          { source_id: source.id, required: true, selector: { mode: "all" } },
        ],
      })
    ).json();
    await page.goto(origin + `/#/subscriptions/${sub.id}?tab=inputs`);
    await page
      .getByRole("button", {
        name: en ? "Manage sources" : "管理来源",
        exact: true,
      })
      .first()
      .click();
    await page
      .getByRole("combobox", {
        name: en ? "Node selection" : "节点选择方式",
        exact: true,
      })
      .click();
    await page
      .getByRole("option", {
        name: en ? "Follow selection rules" : "按规则自动跟随",
        exact: true,
      })
      .click();
    await page.getByRole("checkbox", { name: "SG", exact: true }).waitFor();
    await page.getByRole("checkbox", { name: "JP", exact: true }).check();
    await page.getByRole("checkbox", { name: "fast", exact: true }).check();
    const inventory = page.getByRole("region", {
      name: en ? "Subscription nodes" : "订阅节点",
      exact: true,
    });
    await inventory
      .getByText(en ? "Excluded by selection rules" : "被自动规则排除", {
        exact: true,
      })
      .first()
      .waitFor({ state: "attached" });
    await inventory.getByRole("button", { name: en ? "Filter nodes" : "筛选节点", exact: true }).click();
    await inventory
      .getByRole("combobox", {
        name: en ? "Region labels" : "地区标注",
        exact: true,
      })
      .click();
    await page.getByRole("option", { name: "JP", exact: true }).click();
    await inventory
      .getByText(en ? "Matching nodes · 1" : "1 个匹配节点", { exact: true })
      .waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await screenshot("subscription-region-rules");
    await page
      .getByRole("button", {
        name: en ? "Save and update" : "保存并更新",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: en ? "Manage sources" : "管理来源",
        exact: true,
      })
      .first()
      .and(page.locator('[aria-expanded="false"]')).waitFor();
    const result = await (
      await f.request(`/subscriptions/${sub.id}`, "alice")
    ).json();
    assert.equal(result.base_node_count, 1);
    assert.deepEqual(result.inputs[0].selector.regions, ["JP"]);
    assert.deepEqual(result.inputs[0].selector.tags, ["fast"]);
    await page.waitForLoadState("networkidle");
    await context.close();
  }
});
