import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("edit aliases in both languages, preserve source names and subscription URL", async (t) => {
  const origin = "http://127.0.0.1:18826";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const response = await f.request("/sources", "alice", "POST", {
    name: "Alias source",
    kind: "manual",
    nodes: [
      {
        name: "Tokyo",
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic-alias",
      },
    ],
  });
  assert.equal(response.status, 201);
  const source = await response.json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en";
    const sub = await (
      await f.request("/subscriptions", "alice", "POST", {
        name: "Alias workflow " + language,
        target: "clash-meta",
        inputs: [
          {
            source_id: source.id,
            required: false,
            selector: { mode: "all" },
            output_aliases: { [source.nodes[0].id]: "Before" },
          },
        ],
      })
    ).json();
    const path = "/subscriptions/" + sub.id;
    const link = await (await f.request(path + "/link", "alice")).json();
    const context = await spaContext(browser, f, origin, language);
    const page = await context.newPage();
    await page.goto(origin + "/#/subscriptions/" + sub.id + "?tab=inputs");
    await page
      .getByRole("button", {
        name: en ? /^Node names/ : /^节点命名/,
      })
      .click();

    const alias = page.getByRole("textbox", {
      name: en ? "Alias for Tokyo" : "Tokyo的输出别名",
      exact: false,
    });
    await alias.fill("[JP]My Tokyo");
    const ids = page.getByRole("checkbox", {
      name: en ? "Append an ID to exported node names" : "在导出的节点名后追加防重名 ID",
    });
    assert.equal(await ids.isChecked(), false);
    await ids.check();
    assert.equal((await (await f.request(path, "alice")).json()).revision, 1);
    const output = process.env.PALSPROXY_SCREENSHOT_DIR;
    await page.evaluate(() => window.scrollTo(0, 0));
    if (output)
      await page.screenshot({
        path: resolve(output, `subscription-aliases-${language}.png`),
        fullPage: true,
      });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: en ? "Done" : "完成", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: en ? "Save and update" : "保存并更新",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: en ? "Save and update" : "保存并更新",
        exact: true,
      })
      .waitFor({ state: "hidden" });
    assert.equal(
      (await (await f.request(path, "alice")).json()).inputs[0].output_aliases[
        source.nodes[0].id
      ],
      "[JP]My Tokyo",
    );
    assert.equal(
      (await (await f.request(path + "/link", "alice")).json()).url,
      link.url,
    );
    const downloadName = async () => {
      const result = await f.dispatch(link.url, { method: "GET", headers: {} });
      assert.equal(result.status, 200);
      return parse(await result.text()).proxies[0].name;
    };
    const name = await downloadName();
    assert.match(name, /^\[JP\]My Tokyo \[[a-f0-9]{8}\]$/);
    const preview = await f.request(path + "/configuration-preview", "alice", "POST", { target: "surge" });
    assert.ok((await preview.json()).conf.includes("\n" + name + " = ss,"));
    await page.reload();
    await page.getByText("[JP]My Tokyo", { exact: true }).first().waitFor({ state: "attached" });
    await page
      .getByRole("button", { name: en ? /^Node names/ : /^节点命名/ })
      .click();
    assert.equal(await ids.isChecked(), true);
    if (output) {
      await page.getByRole("dialog").screenshot({
        path: resolve(output, `node-names-${language}.png`),
      });
    }
    await ids.uncheck();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: en ? "Done" : "完成", exact: true })
      .click();
    const save = page.getByRole("button", { name: en ? "Save and update" : "保存并更新", exact: true });
    const notice = page.getByText(en ? "Exported node names will no longer include IDs" : "导出节点名将不再追加防重名 ID");
    await notice.waitFor();
    await save.click();
    await notice.waitFor({ state: "hidden" });
    assert.equal(await downloadName(), "[JP]My Tokyo");
    await page.reload();
    await page
      .getByRole("button", { name: en ? /^Node names/ : /^节点命名/ })
      .click();
    assert.equal(await ids.isChecked(), false);
    await context.close();
  }
});
