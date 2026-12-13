import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("members configure automatic rules, preview exclusions and preserve their subscription link", async (t) => {
  const origin = "http://127.0.0.1:18830";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Travel nodes",
      kind: "manual",
      nodes: ["Tokyo 01", "Tokyo 02", "London 01"].map((name) => ({
        name,
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic-" + name,
      })),
    })
  ).json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en";
    const sub = await (
      await f.request("/subscriptions", "alice", "POST", {
        name: "Travel",
        target: "clash-meta",
        inputs: [
          {
            source_id: source.id,
            required: false,
            selector: { mode: "all" },
          },
        ],
      })
    ).json();
    const path = "/subscriptions/" + sub.id;
    const link = await (await f.request(path + "/link", "alice")).json();
    const context = await spaContext(browser, f, origin, language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(origin + "/#" + path + "?tab=inputs");
    await page
      .getByRole("button", {
        name: en ? "Manage sources" : "管理来源",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: en ? "Adjust node selection" : "调整节点选择",
        exact: true,
      })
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
    const name = page.getByRole("textbox", {
      name: en ? "Original name contains" : "原节点名包含",
      exact: true,
    });
    await name.fill("Tokyo");
    await page
      .getByRole("checkbox", { name: "Shadowsocks", exact: true })
      .check();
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
    await page
      .getByText(en ? "Removed · 1" : "移除 · 1", { exact: true })
      .waitFor();
    assert.equal((await (await f.request(path, "alice")).json()).revision, 1);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-rules-${language}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    }
    await page
      .getByRole("button", {
        name: en ? "Save and update" : "保存并更新",
        exact: true,
      })
      .click();
    await name.waitFor({ state: "hidden" });
    assert.deepEqual(
      (await (await f.request(path, "alice")).json()).inputs[0].selector,
      { mode: "rules", name_contains: "Tokyo", protocols: ["ss"] },
    );
    assert.equal(
      (await (await f.request(path + "/link", "alice")).json()).url,
      link.url,
    );
    const output = await f.dispatch(link.url, { method: "GET", headers: {} });
    assert.equal(output.status, 200);
    const text = await output.text();
    assert.match(text, /Tokyo 01/);
    assert.doesNotMatch(text, /London/);
    await page.reload();
    await page
      .getByRole("button", {
        name: en ? "Manage sources" : "管理来源",
        exact: true,
      })
      .click();
    assert.equal(await name.inputValue(), "Tokyo");
    const chooseMode = async (label: string) => {
      await page
        .getByRole("combobox", {
          name: en ? "Node selection" : "节点选择方式",
          exact: true,
        })
        .click();
      await page.getByRole("option", { name: label, exact: true }).click();
    };
    const save = page.getByRole("button", {
      name: en ? "Save and update" : "保存并更新",
      exact: true,
    });
    const edit = page.getByRole("button", {
      name: en ? "Manage sources" : "管理来源",
      exact: true,
    });
    await chooseMode(en ? "Use selected nodes" : "固定选中的节点");
    assert.equal(await name.count(), 0);
    await save.click();
    await page.getByRole("alert").first().waitFor();
    assert.equal((await (await f.request(path, "alice")).json()).revision, 2);
    await inventory
      .getByRole("checkbox", { name: /London 01/ })
      .check();
    if (process.env.PALSPROXY_SCREENSHOT_DIR) {
      await page
        .getByRole("combobox", {
          name: en ? "Node selection" : "节点选择方式",
          exact: true,
        })
        .scrollIntoViewIfNeeded();
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-fixed-mode-${language}.png`,
        ),
        animations: "disabled",
      });
    }
    await save.click();
    await save.waitFor({state:"hidden"});
    const fixed = await (await f.request(path, "alice")).json();
    assert.deepEqual(fixed.inputs[0].selector, {
      mode: "fixed",
      node_ids: [source.nodes[2].id],
    });
    assert.equal(fixed.base_node_count, 1);
    const fixedOutput = await f.dispatch(link.url, {
      method: "GET",
      headers: {},
    });
    assert.equal(fixedOutput.status, 200);
    const fixedText = await fixedOutput.text();
    assert.match(fixedText, /London 01/);
    assert.doesNotMatch(fixedText, /Tokyo/);
    await edit.click();
    await chooseMode(en ? "Follow all nodes" : "跟随全部节点");
    await save.click();
    await save.waitFor({state:"hidden"});
    const all = await (await f.request(path, "alice")).json();
    assert.deepEqual(all.inputs[0].selector, { mode: "all" });
    assert.equal(all.base_node_count, 3);
    const allOutput = await f.dispatch(link.url, {
      method: "GET",
      headers: {},
    });
    assert.equal(allOutput.status, 200);
    const allText = await allOutput.text();
    assert.match(allText, /London 01/);
    assert.match(allText, /Tokyo 01/);
    await edit.click();
    await page
      .getByRole("button", {
        name: en ? "Adjust node selection" : "调整节点选择",
        exact: true,
      })
      .click();
    await chooseMode(en ? "Follow selection rules" : "按规则自动跟随");
    assert.equal(await name.inputValue(), "");
    assert.equal(
      await page
        .getByRole("checkbox", { name: "Shadowsocks", exact: true })
        .isChecked(),
      false,
    );
    await name.fill("London");
    await save.click();
    await save.waitFor({state:"hidden"});
    const rulesAgain = await (await f.request(path, "alice")).json();
    assert.deepEqual(rulesAgain.inputs[0].selector, {
      mode: "rules",
      name_contains: "London",
      protocols: [],
    });
    assert.equal(rulesAgain.base_node_count, 1);
    assert.equal(
      (await (await f.request(path + "/link", "alice")).json()).url,
      link.url,
    );
    await page.waitForLoadState("networkidle");
    await context.close();
  }
});
