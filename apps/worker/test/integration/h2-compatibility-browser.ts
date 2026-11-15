import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import {
  launchBrowser,
  spaContext,
  activateWithKeyboard,
} from "../fixtures/spa-browser.ts";

test("H2 compatibility explains recovery without losing the subscription draft in both languages", async (t) => {
  const origin = "http://127.0.0.1:18911",
    f = await circleFixture(t, { runtime: true, origin }),
    browser = await launchBrowser();
  t.after(() => browser.close());
  const response = await f.request("/sources", "alice", "POST", {
    name: "H2 source",
    kind: "manual",
    nodes: [
      {
        name: "H2 node",
        protocol: "vless",
        server: "synthetic-node.invalid",
        port: 443,
        password: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        security: "tls",
        sni: "synthetic-node.invalid",
        network: "h2",
      },
    ],
  });
  assert.equal(response.status, 201, await response.clone().text());
  const source = await response.json();
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(10000);
    const shot = async (name: string) => {
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `${name}-${lang}.png`,
          ),
          animations: "disabled",
        });
    };
    await page.goto(origin + `/#/sources/${source.id}?tab=nodes`);
    await page
      .getByRole("button", {
        name: (en ? "Edit node " : "编辑节点 ") + "H2 node",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog"),
      hint = dialog.getByText(
        en
          ? "Match the server path and Host. For Trojan or VLESS with UDP or multiplexing over HTTP/2, use sing-box with TLS. Current Mihomo cannot use these combinations; choose another transport when using Mihomo."
          : "路径与 Host 需和服务器一致。Trojan 或启用 UDP／连接复用的 VLESS HTTP/2 请使用 sing-box 并开启 TLS；当前 Mihomo 无法使用这些组合，使用 Mihomo 时请选择其他传输。",
        { exact: true },
      );
    await hint.scrollIntoViewIfNeeded();
    await shot("h2-hint");
    await dialog
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true })
      .click();
    await dialog.waitFor({ state: "hidden" });
    await page.goto(origin + "/#/subscriptions/new?source=" + source.id);
    const name = page.getByRole("textbox", {
      name: en ? "Subscription name" : "订阅名称",
      exact: true,
    });
    await name.fill("H2 recovery " + lang);
    const create = page.getByRole("button", {
      name: en ? "Create subscription" : "创建订阅",
      exact: true,
    });
    await activateWithKeyboard(create);
    const alert = page
      .getByRole("alert")
      .filter({ hasText: en ? "Mihomo cannot use VLESS" : "Mihomo 无法使用" });
    await alert.waitFor();
    assert.equal(await name.inputValue(), "H2 recovery " + lang);
    await alert.scrollIntoViewIfNeeded();
    await shot("h2-recovery");
    await page
      .getByRole("combobox", {
        name: en ? "Client format" : "客户端格式",
        exact: true,
      })
      .click();
    await page.getByRole("option", { name: "sing-box", exact: true }).click();
    await activateWithKeyboard(create);
    await page.waitForURL(/#\/subscriptions\/[a-f0-9-]+$/);
    const id = page.url().split("/").at(-1)!;
    const saved = await (
      await f.request("/subscriptions/" + id, "alice")
    ).json();
    assert.equal(saved.target, "sing-box");
    assert.equal(saved.name, "H2 recovery " + lang);
    assert.equal(saved.inputs[0].source_id, source.id);
    await context.close();
  }
});
