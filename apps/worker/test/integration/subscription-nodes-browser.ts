import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("node inventory filters all candidates; draft review and discard preserve saved configuration", async (t) => {
  const origin = "http://127.0.0.1:18827";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const sourceResponse = await f.request("/sources", "alice", "POST", {
    name: "Preview source",
    kind: "manual",
    nodes: Array.from({ length: 13 }, (_, index) => ({
      name: "Node " + String(index + 1).padStart(2, "0"),
      protocol: "ss",
      server: "example.invalid",
      port: 443,
      cipher: "aes-128-gcm",
      password: "synthetic-preview-" + index,
    })),
  });
  assert.equal(sourceResponse.status, 201);
  const source = await sourceResponse.json();
  const extra = await (
    await f.request("/sources", "alice", "POST", {
      name: "Extra source",
      kind: "manual",
      nodes: [
        {
          name: "Extra",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic-extra",
        },
      ],
    })
  ).json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en";
    const response = await f.request("/subscriptions", "alice", "POST", {
      name: "Daily " + language,
      target: "clash-meta",
      inputs: [
        {
          source_id: source.id,
          required: false,
          selector: {
            mode: "fixed",
            node_ids: source.nodes.slice(0, 11).map((node: any) => node.id),
          },
        },
      ],
    });
    assert.equal(response.status, 201);
    const sub = await response.json();
    const path = "/subscriptions/" + sub.id;
    const context = await spaContext(browser, f, origin, language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(origin + "/#" + path + "?tab=inputs");
    const inventory = page.getByRole("region", {
      name: en ? "Subscription nodes" : "订阅节点",
      exact: true,
    });
    await inventory
      .getByText(en ? "11 of 13 nodes selected" : "已选 11 / 13 个节点", {
        exact: true,
      })
      .waitFor();
    await inventory
      .getByRole("button", { name: en ? "Next" : "下一页", exact: true })
      .click();
    await inventory
      .getByText("Node 13", { exact: true })
      .last()
      .waitFor({ state: "attached" });
    await inventory.getByRole("textbox").fill("Node 01");
    await inventory
      .getByText(en ? "Matching nodes · 1" : "1 个匹配节点", { exact: true })
      .waitFor();
    assert.equal(
      await inventory.getByRole("button", { name: en ? "Previous" : "上一页", exact: true }).count(),0,
    );
    await inventory
      .getByRole("button", {
        name: en ? "Clear filters" : "清除筛选",
        exact: true,
      })
      .click();
    await inventory
      .getByRole("button", {
        name: en ? "Filter nodes" : "筛选节点",
        exact: true,
      })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("combobox", { name: en ? "Selection result" : "选择结果" })
      .click();
    await page
      .getByRole("option", {
        name: en ? "Not included" : "未纳入",
        exact: true,
      })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: en ? "Done" : "完成", exact: true })
      .click();
    await inventory
      .getByText(en ? "Matching nodes · 2" : "2 个匹配节点", { exact: true })
      .waitFor();
    assert.equal(
      await inventory.getByRole("button", { name: en ? "Next" : "下一页", exact: true }).count(),0,
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    const output = process.env.PALSPROXY_SCREENSHOT_DIR;
    if (output)
      await page.screenshot({
        path: resolve(output, `subscription-nodes-${language}.png`),
        fullPage: true,
        animations: "disabled",
      });
    await page
      .getByRole("button", {
        name: en ? "Manage sources" : "管理来源",
        exact: true,
      })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: en ? "Done" : "完成", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: en ? "More actions" : "更多操作",
        exact: true,
      })
      .click();
    await page
      .getByRole("menuitem", { name: en ? "Rename" : "重命名", exact: true })
      .click();
    const name = page.getByRole("textbox", {
      name: en ? "Subscription name" : "订阅名称",
      exact: true,
    });
    await name.fill("Trip");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: en ? "Done" : "完成", exact: true })
      .click();
    await inventory.getByRole("checkbox",{name:/Node 12/}).click();
    await inventory.getByRole("button",{name:en?"Clear filters":"清除筛选",exact:true}).click();
    await inventory.getByRole("checkbox",{name:/Node 02/}).uncheck();
    await page
      .getByRole("button", { name: en ? /^Node names/ : /^节点命名/ })
      .click();
    await page
      .getByRole("button", {
        name: en ? "Output aliases" : "输出别名",
        exact: true,
      })
      .click();
    await page
      .getByRole("textbox", {
        name: en ? "Alias for Node 01" : "Node 01的输出别名",
        exact: false,
      })
      .fill("Home");
    await page
      .getByRole("button", {
        name: en ? "Output aliases" : "输出别名",
        exact: true,
      })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: en ? "Done" : "完成", exact: true })
      .click();
    const summary = page.getByRole("region", {
      name: en ? "Review changes" : "保存前检查",
      exact: true,
    });
    await summary
      .getByText(en ? "Rename to “Trip”" : "名称改为“Trip”", { exact: true })
      .waitFor();
    await summary
      .getByText(
        en
          ? "Update selection, aliases or availability requirements for sources (1)"
          : "调整 1 个来源的节点选择、别名或必选设置",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      (await (await f.request(path, "alice")).json()).name,
      sub.name,
    );
    const delta = summary.getByRole("region", {
      name: en ? "Candidate node changes" : "候选节点变化",
      exact: true,
    });
    for (const label of en
      ? ["Added", "Removed", "Renamed"]
      : ["新增", "移除", "改名"])
      await delta.getByText(label + " · 1", { exact: true }).waitFor();
    await delta
      .getByRole("button", {
        name: en ? "View node changes" : "查看节点变化",
        exact: true,
      })
      .click();
    for (const nodeName of ["Home", "Node 02", "Node 12"])
      await delta.getByText(nodeName, { exact: true }).waitFor();
    await delta
      .getByText(en ? "Previous name · Node 01" : "原名称 · Node 01", {
        exact: true,
      })
      .waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    if (output)
      await page.screenshot({
        path: resolve(output, `subscription-changes-${language}.png`),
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
        name: en ? "Keep editing" : "继续编辑",
        exact: true,
      })
      .click();
    await page
      .getByText(en ? "Rename to “Trip”" : "名称改为“Trip”", { exact: true })
      .waitFor();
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
    await page
      .getByRole("button", {
        name: en ? "Manage sources" : "管理来源",
        exact: true,
      })
      .waitFor();
    assert.equal((await (await f.request(path, "alice")).json()).revision, 1);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.goto(
      origin + "/#" + path + "?tab=inputs&edit=1&addSource=" + extra.id,
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: en ? "Done" : "完成", exact: true })
      .click();
    await page
      .getByText(en ? "Add sources (1)" : "添加 1 个来源", { exact: true })
      .waitFor();
    assert.equal(
      (await (await f.request(path, "alice")).json()).inputs.length,
      1,
    );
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
    await page
      .getByRole("button", {
        name: en ? "Manage sources" : "管理来源",
        exact: true,
      })
      .waitFor();
    // A failed fresh read must not continue presenting cached nodes as current results.
    await page.route(origin + "/api/v1/sources/" + source.id, (route: any) =>
      route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "not_found", message: "Unavailable" },
        }),
      }),
    );
    await page.reload();
    await inventory.getByText(
      en
        ? "Source data is incomplete. Retry the failed sources to check for matching nodes."
        : "来源数据不完整，请重试加载失败的来源后再确认匹配节点。",
      { exact: true },
    ).waitFor();
    assert.equal(await inventory.getByText(
      en
        ? "No matching nodes. Adjust the filters or selected sources."
        : "没有匹配节点，可调整筛选或已选来源。",
      { exact: true },
    ).count(), 0);
    await inventory
      .getByText(
        en ? "Unable to load selected source 1." : "第 1 个已选来源加载失败。",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      await inventory.getByText("Node 01", { exact: true }).count(),
      0,
    );
    await page
      .getByRole("button", {
        name: en ? "Manage sources" : "管理来源",
        exact: true,
      })
      .click();
    await page.getByRole("checkbox",{name:/Extra source/}).check();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: en ? "Done" : "完成", exact: true })
      .click();
    await delta
      .getByText(
        en
          ? "Incomplete sources · 1. Counts cover only comparable candidates; final save revalidates all dependencies."
          : "有 1 个来源不可用或信息不完整。仅统计可比较候选，保存时重新校验全部依赖。",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      await delta
        .getByText(
          en
            ? "No candidate additions, removals or renames in this comparison."
            : "本次比较没有候选节点增减或改名。",
          { exact: true },
        )
        .count(),
      0,
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    if (output)
      await page.screenshot({
        path: resolve(
          output,
          `subscription-node-changes-partial-${language}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    await page.waitForLoadState("networkidle");
    await context.close();
  }
});
