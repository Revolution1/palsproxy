import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import {
  subscriptionConfigurationSchema,
  configurationText,
} from "@palsproxy/contracts";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import type { Request, Response } from "playwright";

const profile = `proxies:
  - {name: secret-name, server: test.invalid, password: synthetic-secret}
proxy-groups:
  - {name: CN2, type: select, proxies: [secret-name]}
  - {name: Default, type: select, proxies: [CN2,DIRECT]}
rules:
  - DOMAIN-SUFFIX,example.org,CN2
  - MATCH,Default`;

test("import, bind, check conflicts, upgrade and preserve local nodes", async (t) => {
  const origin = "http://127.0.0.1:18989";
  const f = await circleFixture(t, { runtime: true, origin });
  const src = await (
    await f.request("/sources", "alice", "POST", {
      name: "Cloud",
      kind: "manual",
      nodes: [
        {
          name: "LA",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic-source",
        },
      ],
    })
  ).json();
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", {
      name: "CN2 demo",
      target: "clash-meta",
      inputs: [
        { source_id: src.id, required: true, selector: { mode: "all" } },
      ],
    })
  ).json();
  assert.ok(sub.id);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const path = "/subscriptions/" + sub.id;
  const context = await spaContext(browser, f, origin, "zh-CN");
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const shot = async (name: string) => {
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        animations: "disabled",
        path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, name + ".png"),
      });
  };
  const select = async (name: string, option: RegExp) => {
    await page.getByRole("combobox", { name, exact: true }).click();
    await page.getByRole("option", { name: option }).click();
  };
  const setFile = async (text: string) =>
    page.locator('input[type="file"]').setInputFiles({
      name: "profile.yaml",
      mimeType: "text/yaml",
      buffer: Buffer.from(text),
    });
  const read = async () => (await f.request(path, "alice")).json();
  const saved = async () => {
    const response = page.waitForResponse(
      (r: Response) =>
        r.url() === origin + "/api/v1" + path && r.request().method() === "PUT",
    );
    await button("保存并更新").click();
    assert.equal((await response).status(), 200);
    return read();
  };
  let leaked = false;
  page.on("request", (request: Request) => {
    if (
      /secret-name|synthetic-secret|test\.invalid/.test(
        request.url() + (request.postData() ?? ""),
      )
    )
      leaked = true;
  });
  try {
    await page.goto(origin + "/#/recipes");
    await button("导入 Clash 模板").click();
    await setFile(profile.replace("DOMAIN-SUFFIX", "RULE-SET"));
    await page.getByText(/暂不支持 RULE-SET/).waitFor();
    assert.ok(await button("保存到我的模板").isDisabled());
    await setFile(profile);
    await page.getByRole("textbox", { name: "模板名称" }).fill("CN2 portable");
    await button("查看导入的规则").click();
    await page.getByText(/DOMAIN-SUFFIX,example.org,CN2/).waitFor();
    await shot("import");
    await button("保存到我的模板").click();
    await button("使用模板 · CN2 portable").waitFor();
    const detail = page.url();
    await button("使用模板 · CN2 portable").click();
    await button("选择 CN2 demo").click();
    await button("在草稿中补齐").click();
    await select("CN2 · 固定节点 1", /LA/);
    const before = await saved();
    assert.equal(before.template.version, 1);
    assert.equal(before.routing.custom.groups[0].members[0].kind, "node");
    await page.goto(detail);
    await button("导入为新版本").click();
    await setFile(
      profile
        .replace("secret-name]", "secret-name, DIRECT]")
        .replace("example.org", "example.com"),
    );
    await button("保存新版本").click();
    await page.waitForURL("**/versions/2");
    assert.equal((await read()).template.version, 1);
    await page.goto(origin + "/#" + path);
    await button("有新版本 v2 · 查看更新").click();
    await page.getByText(/以下项目在两边/).waitFor();
    assert.ok(await button("应用到订阅草稿").isDisabled());
    await shot("upgrade");
    await button("取消").click();
    assert.equal((await read()).revision, before.revision);
    await button("有新版本 v2 · 查看更新").click();
    await select("选择「CN2」的版本", /保留本地修改/);
    await button("应用到订阅草稿").click();
    assert.equal((await read()).revision, before.revision);
    const after = await saved();
    assert.equal(after.template.version, 2);
    assert.deepEqual(
      after.routing.custom.groups[0],
      before.routing.custom.groups[0],
    );
    assert.equal(after.routing.custom.rules, undefined);
    assert.equal(leaked, false);
    for (const target of ["clash-meta", "surge", "sing-box"]) {
      const response = await f.request(
        path + "/configuration-preview",
        "alice",
        "POST",
        { target },
      );
      assert.equal(response.status, 200, target);
      const content = configurationText(
        subscriptionConfigurationSchema.parse(await response.json()),
      );
      assert.ok(
        !content.includes("example.org") &&
          !content.includes("synthetic-secret"),
        target,
      );
      if (target === "sing-box") {
        const { route } = JSON.parse(content);
        assert.deepEqual(route.rules[0].domain_suffix, ["example.com"]);
        assert.ok(route.rules[0].outbound.endsWith(" CN2"));
        assert.ok(route.final.endsWith(" Default"));
      } else {
        const matched = content.indexOf("DOMAIN-SUFFIX,example.com,");
        const fallback = content.indexOf(
          target === "surge" ? "FINAL," : "MATCH,",
        );
        assert.ok(
          matched >= 0 &&
            fallback > matched &&
            content.slice(matched, fallback).includes("CN2") &&
            content.slice(fallback).includes("Default"),
          target,
        );
      }
    }
  } catch (e) {
    await shot("failure");
    throw e;
  }
  await context.close();
  const mobile = await spaContext(browser, f, origin, "en");
  const small = await mobile.newPage();
  small.setDefaultTimeout(9000);
  await small.goto(origin + "/#/recipes");
  await small.getByRole("button", { name: "Import Clash template" }).click();
  await small.locator('input[type="file"]').setInputFiles({
    name: "test.yaml",
    mimeType: "text/yaml",
    buffer: Buffer.from(profile),
  });
  await small.getByRole("textbox", { name: "Template name" }).fill("Mobile");
  await small.getByRole("combobox", { name: "Import scope" }).click();
  await small.getByRole("option", { name: "Groups only" }).click();
  await small.getByRole("combobox", { name: /Default group/ }).waitFor();
  assert.ok(
    await small
      .getByRole("button", { name: "Save to My templates" })
      .isDisabled(),
  );
  assert.equal(
    await small.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  if (process.env.PALSPROXY_SCREENSHOT_DIR)
    await small.screenshot({
      animations: "disabled",
      path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, "mobile.png"),
    });
  await mobile.close();
});
