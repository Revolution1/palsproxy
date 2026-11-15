import { parse } from "yaml";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import {
  launchBrowser,
  spaContext,
  activateWithKeyboard,
} from "../fixtures/spa-browser.ts";

test("multiplex controls save once and preserve protocol, padding and source options in both languages", async (t) => {
  const origin = "http://127.0.0.1:18909",
    f = await circleFixture(t, { runtime: true, origin }),
    browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(10000);
    const controls = async (scope: any) => {
      await scope
        .getByRole("combobox", {
          name: en ? "Multiplex protocol" : "复用协议",
          exact: true,
        })
        .click();
      await page.getByRole("option", { name: "smux", exact: true }).click();
      await scope
        .getByLabel(
          en ? "Maximum connections (optional)" : "最多连接数（可选）",
          { exact: true },
        )
        .fill("2");
      await scope
        .getByLabel(en ? "Enable padding" : "启用填充", { exact: true })
        .check();
      assert(
        await scope
          .getByLabel(en ? "Enable connection multiplexing" : "启用连接复用", {
            exact: true,
          })
          .isChecked(),
      );
    };
    for (const protocol of ["trojan", "vmess", "vless"]) {
      const machine = await (
        await f.request("/machines", "alice", "POST", {
          name: "Multiplex server " + lang,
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
          name: protocol + " multiplex",
          settings: {
            protocol,
            listen: "127.0.0.1",
            port: 8443,
            server: "node.example.test",
            server_port: 443,
            server_name: "example.com",
            certificate_ref: "main",
            multiplex: {},
          },
        },
        { "If-Match": '"1"' },
      );
      assert.equal(response.status, 201, await response.clone().text());
      const node = await response.json(),
        path = `/machines/${machine.id}/nodes/${node.node_id}`;
      await page.goto(origin + "/#" + path);
      await page
        .getByRole("button", {
          name: en ? "Edit node" : "编辑节点",
          exact: true,
        })
        .click();
      const dialog = page.getByRole("dialog");
      await controls(dialog);
      await dialog
        .getByLabel(
          en ? "Maximum connections (optional)" : "最多连接数（可选）",
          { exact: true },
        )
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
            `multiplex-${protocol}-${lang}.png`,
          ),
          animations: "disabled",
        });
      await activateWithKeyboard(
        dialog.getByRole("button", { name: en ? "Save" : "保存", exact: true }),
      );
      await dialog.waitFor({ state: "hidden" });
      assert.deepEqual(
        (await (await f.request(path, "alice")).json()).node.settings.multiplex,
        { protocol: "smux", max_connections: 2, padding: true },
      );
      await page.goto(origin + "/#" + path + "?tab=connection");
      await page
        .getByText("smux · " + (en ? "Enable padding" : "启用填充"), {
          exact: true,
        })
        .waitFor();
    }
    const created = await f.request("/sources", "alice", "POST", {
      name: "Multiplex source " + lang,
      kind: "manual",
      nodes: [
        {
          name: "Multiplex source node",
          protocol: "trojan",
          server: "source.example.test",
          port: 443,
          password: "synthetic-mux-secret",
          sni: "source.example.test",
          multiplex: {},
        },
      ],
    });
    assert.equal(created.status, 201, await created.clone().text());
    const source = await created.json();
    await page.goto(origin + `/#/sources/${source.id}?tab=nodes`);
    await page
      .getByRole("button", {
        name: (en ? "Edit node " : "编辑节点 ") + "Multiplex source node",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await controls(dialog);
    await dialog
      .getByLabel(
        en ? "Maximum connections (optional)" : "最多连接数（可选）",
        { exact: true },
      )
      .scrollIntoViewIfNeeded();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `multiplex-source-${lang}.png`,
        ),
        animations: "disabled",
      });
    await dialog
      .getByRole("button", {
        name: en ? "Review node changes" : "检查节点变更",
        exact: true,
      })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", {
        name: en ? "Confirm action" : "确认操作",
        exact: true,
      })
      .click();
    await dialog.waitFor({ state: "hidden" });
    const subResponse = await f.request("/subscriptions", "alice", "POST", {
      name: "Multiplex browser output",
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    });
    assert.equal(subResponse.status, 201, await subResponse.clone().text());
    const sub = await subResponse.json();
    const link = await (
        await f.request("/subscriptions/" + sub.id + "/link", "alice")
      ).json(),
      download = await f.dispatch(link.url, { method: "GET", headers: {} });
    assert.equal(download.status, 200, await download.clone().text());
    assert.deepEqual(parse(await download.text()).proxies[0].smux, {
      enabled: true,
      protocol: "smux",
      padding: true,
      "max-connections": 2,
    });
    await context.close();
  }
});
