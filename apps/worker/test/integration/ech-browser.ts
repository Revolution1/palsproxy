import { parse } from "yaml";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import {
  launchBrowser,
  spaContext,
  activateWithKeyboard,
  assertAuditSurface,
} from "../fixtures/spa-browser.ts";
import { echNodeKeys } from "../../src/crypto/ech.ts";

test("ECH server and source controls preserve drafts and save in Chinese and English", async (t) => {
  const origin = "http://127.0.0.1:18906",
    f = await circleFixture(t, { runtime: true, origin }),
    browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    for (const protocol of ["trojan", "vmess", "vless"]) {
      const machine = await (
        await f.request("/machines", "alice", "POST", {
          name: "ECH server " + lang,
        })
      ).json();
      await f.db
        .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
        .bind(machine.id)
        .run();
      const response = await f.request(
        `/machines/${machine.id}/nodes`,
        "alice",
        "POST",
        {
          name: protocol + " ECH",
          settings: {
            protocol,
            listen: "127.0.0.1",
            port: 8443,
            server: "node.example.test",
            server_port: 443,
            server_name: "example.com",
            certificate_ref: "main",
            ech: { public_name: "public.example.test" },
          },
        },
        { "If-Match": '"1"' },
      );
      assert.equal(response.status, 201);
      const node = await response.json();
      const path = `/machines/${machine.id}/nodes/${node.node_id}`;
      await page.goto(origin + "/#" + path);
      await page
        .getByRole("heading", { name: protocol + " ECH", exact: true })
        .waitFor();
      const open = async () => {
        await activateWithKeyboard(
          page.getByRole("button", {
            name: en ? "Edit endpoint" : "编辑入口",
            exact: true,
          }),
        );
        return page.getByRole("dialog");
      };
      let dialog = await open();
      const publicName = en ? "ECH public name" : "ECH 外层域名";
      assert.equal(
        await dialog.getByLabel(publicName, { exact: true }).inputValue(),
        "public.example.test",
      );
      await dialog
        .getByLabel(publicName, { exact: true })
        .fill("draft.example.test");
      await activateWithKeyboard(
        dialog.getByRole("button", {
          name: en ? "Cancel" : "取消",
          exact: true,
        }),
      );
      const discard = page.getByRole("alertdialog");
      await discard
        .getByRole("button", {
          name: en ? "Discard and leave" : "放弃修改并离开",
          exact: true,
        })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      assert.equal(
        (await (await f.request(path, "alice")).json()).node.settings.ech
          .public_name,
        "public.example.test",
      );
      dialog = await open();
      await dialog
        .getByLabel(publicName, { exact: true })
        .fill("saved.example.test");
      await dialog
        .getByLabel(publicName, { exact: true })
        .scrollIntoViewIfNeeded();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `ech-${protocol}-${lang}.png`,
          ),
          animations: "disabled",
        });
      await activateWithKeyboard(
        dialog.getByRole("button", { name: en ? "Save" : "保存", exact: true }),
      );
      await dialog.waitFor({ state: "hidden" });
      assert.equal(
        (await (await f.request(path, "alice")).json()).node.settings.ech
          .public_name,
        "saved.example.test",
      );
      await page.goto(origin + "/#" + path + "?tab=connection");
      await page.getByText("saved.example.test", { exact: true }).waitFor();
    }
    const keys = await echNodeKeys({ public_name: "source.example.test" });
    await page.goto(origin + "/#/sources/new");
    await page
      .getByLabel(en ? "Source name" : "来源名称", { exact: true })
      .fill("ECH source " + lang);
    await page
      .getByRole("combobox", {
        name: en ? "Source type" : "来源类型",
        exact: true,
      })
      .click();
    await page
      .getByRole("option", {
        name: en ? "Enter nodes manually" : "手动填写节点",
        exact: true,
      })
      .click();
    await page
      .getByRole("combobox", { name: en ? "Protocol" : "协议", exact: true })
      .click();
    await page.getByRole("option", { name: "Trojan", exact: true }).click();
    await page
      .getByLabel(en ? "Node name" : "节点名称", { exact: true })
      .fill("ECH source node");
    await page
      .getByLabel(en ? "Server address" : "服务器地址", { exact: true })
      .fill("source.example.test");
    await page
      .getByLabel(en ? "Node password" : "节点密码", { exact: true })
      .fill("synthetic-source-password");
    await page.getByLabel(en ? "Port" : "端口", { exact: true }).fill("443");
    await page.getByLabel(/SNI/).fill("source.example.test");
    const client = page.getByLabel(
      en ? "Public ECH configuration" : "ECH 公开配置",
      { exact: true },
    );
    await page.getByRole("combobox",{name:en?"Connection security":"连接安全",exact:true}).click();await page.getByRole("option",{name:"Reality",exact:true}).click();assert.equal(await client.count(),0);
 await page.getByRole("combobox",{name:en?"Connection security":"连接安全",exact:true}).click();await page.getByRole("option",{name:"TLS",exact:true}).click();
 await client.fill(keys.ech_config_list);
    await client.scrollIntoViewIfNeeded();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `ech-source-${lang}.png`,
        ),
        animations: "disabled",
      });
    const saving = page.waitForResponse(
      (response: any) =>
        response.url().endsWith("/api/v1/sources") &&
        response.request().method() === "POST",
    );
    await activateWithKeyboard(
      page.getByRole("button", {
        name: en ? "Save source" : "保存来源",
        exact: true,
      }),
    );
    const sourceResponse = await saving;
    assert.equal(sourceResponse.status(), 201);
    const source = await sourceResponse.json();
    await page.goto(origin + `/#/sources/${source.id}?tab=nodes`);
    const subscription = await (
      await f.request("/subscriptions", "alice", "POST", {
        name: "ECH source verification",
        target: "clash-meta",
        inputs: [
          { source_id: source.id, required: true, selector: { mode: "all" } },
        ],
      })
    ).json();
    const link = await (
      await f.request("/subscriptions/" + subscription.id + "/link", "alice")
    ).json();
    const downloadPath = new URL(link.url).pathname.replace("/api/v1", "");
    const original = await f.request(downloadPath, "unknown");
    assert.equal(original.status, 200);
    assert.equal(
      parse(await original.text()).proxies[0]["ech-opts"].config,
      keys.ech_config_list,
    );
    await page
      .getByRole("button", {
        name: (en ? "Edit node " : "编辑节点 ") + "ECH source node",
        exact: true,
      })
      .click();
    const editor = page.getByRole("dialog");
    const field = editor.getByLabel(
      en ? "Public ECH configuration" : "ECH 公开配置",
      { exact: true },
    );
    assert.equal(await field.inputValue(), keys.ech_config_list);
    const dns = editor.getByRole("checkbox", { name: en ? "Look up ECH configuration via DNS" : "通过 DNS 获取 ECH 配置" });
    const lookup = editor.getByLabel(en ? "ECH lookup domain (optional)" : "ECH 查询域名（可选）");
    await dns.check();
    assert.equal(await field.count(), 0);
    assert.equal(await lookup.inputValue(), "");
    await lookup.fill("lookup.example.test");
    // Keep the existing clear path in Chinese and verify persisted DNS mode in English.
    if (!en) await dns.uncheck();
    await editor
      .getByRole("button", {
        name: en ? "Review node changes" : "检查节点变更",
        exact: true,
      })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", {
        name: en ? "Save node" : "保存节点",
        exact: true,
      })
      .click();
    await editor.waitFor({ state: "hidden" });
    const updated = await f.request(downloadPath, "unknown");
    assert.equal(updated.status, 200);
    assert.deepEqual(parse(await updated.text()).proxies[0]["ech-opts"], en ? {enable:true, "query-server-name":"lookup.example.test"} : undefined);

    await assertAuditSurface(page);
    await page.close();
    await context.close();
  }
});
