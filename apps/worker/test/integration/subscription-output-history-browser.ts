import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("saved output differences and unknown baseline are readable on desktop and phone", async (t) => {
  const origin = "http://127.0.0.1:18884",
    f = await circleFixture(t, { runtime: true, origin });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "My nodes",
      kind: "manual",
      nodes: ["Home", "Travel"].map((name) => ({
        name,
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        password: "synthetic-" + name,
        cipher: "aes-128-gcm",
      })),
    })
  ).json();
  const input = {
    name: "Daily connection",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  };
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", input)
  ).json();
  const response = await f.request(
    `/subscriptions/${sub.id}`,
    "alice",
    "PUT",
    {
      ...input,
      inputs: [
        {
          ...input.inputs[0],
          selector: { mode: "fixed", node_ids: [source.nodes[0].id] },
          output_aliases: { [source.nodes[0].id]: "Home renamed" },
        },
      ],
    },
    { "If-Match": '"1"' },
  );
  assert.equal(response.status, 200, await response.clone().text());
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    await page.goto(origin + `/#/subscriptions/${sub.id}?tab=history`);
    const region = page.getByRole("region", {
      name: en ? "Update history" : "更新记录",
      exact: true,
    });
    await region
      .getByText(
        en
          ? "Output nodes: Added 0 · Removed 1 · Renamed 1"
          : "输出节点：新增 0 · 移除 1 · 改名 1",
        { exact: true },
      )
      .waitFor();
    await region
      .getByText(
        en
          ? "First save; there is no earlier output to compare."
          : "首次保存，没有更早的生成结果可比较。",
        { exact: true },
      )
      .waitFor();
    await region
      .getByRole("button", { name: en ? "Details" : "详情", exact: true })
      .first()
      .click();
    await region
      .getByText(
        en
          ? "Compared with the last successful save after selection, aliases, templates and scripts. This is not a client download record."
          : "与上次成功保存时的处理结果比较，包含筛选、别名、模板和脚本的影响；不是客户端下载记录。",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
      false,
    );
    await region.scrollIntoViewIfNeeded();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-output-history-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    await page.reload();
    await region
      .getByText(
        en
          ? "Output nodes: Added 0 · Removed 1 · Renamed 1"
          : "输出节点：新增 0 · 移除 1 · 改名 1",
        { exact: true },
      )
      .waitFor();
    await context.close();
  }
});
