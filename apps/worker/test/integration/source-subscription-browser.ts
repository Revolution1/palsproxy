import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startMihomo } from "./mihomo-client.ts";
import { parse } from "yaml";
import type { Source } from "@palsproxy/contracts";
import assert from "node:assert/strict";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("selected sources create one subscription and joining an existing subscription only applies on save", async (t) => {
  const executable = process.env.PALSPROXY_MIHOMO_BIN;
  assert(executable, "Set PALSPROXY_MIHOMO_BIN to the verified Mihomo executable");
  const temporary = await mkdtemp(join(tmpdir(), "palsproxy-friend-client-"));
  t.after(() => rm(temporary, {recursive:true,force:true}));
  const origin = "http://127.0.0.1:18810";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const mobile of [false, true]) {
    const prefix = mobile ? "手机批选" : "桌面批选";
    const sources: Source[] = [];
    for (const suffix of ["A", "B", "C"]) {
      const response = await f.request("/sources", "bob", "POST", {
        name: prefix + suffix,
        kind: "manual",
        sharing: {visibility:"circle",groups:[],excluded_member_ids:[]},
        nodes: [
          {
            name: suffix,
            protocol: "ss",
            server: "example.invalid",
            port: 443,
            cipher: "aes-128-gcm",
            password: "synthetic-selection-" + suffix,
          },
        ],
      });
      assert.equal(response.status, 201);
      sources.push(await response.json());
    }
    const context = await spaContext(browser, f, origin, "zh-CN");
    const page = await context.newPage();
    if (mobile) await page.setViewportSize({ width: 390, height: 844 });
    page.setDefaultTimeout(10000);
    const select = async (indexes: number[]) => {
      await page.goto(origin + "/#/sources");
      await page
        .getByRole("textbox", { name: "搜索来源名称", exact: true })
        .fill(prefix);
      for (const index of indexes)
        await page
          .locator(".source-card")
          .filter({ hasText: sources[index].name })
          .getByRole("checkbox")
          .check();
    };
    await select([0, 1]);
    await page.getByRole("link", { name: "创建订阅", exact: true }).click();
    await page
      .getByRole("textbox", { name: "订阅名称", exact: true })
      .fill(prefix);
    await page.getByRole("button", { name: "创建订阅", exact: true }).click();
    await page.waitForURL(/#\/subscriptions\/[a-f0-9-]+$/);
    const id = page.url().split("/subscriptions/")[1];
    const read = async () =>
      (await f.request("/subscriptions/" + id, "alice")).json();
    const link = await (
      await f.request("/subscriptions/" + id + "/link", "alice")
    ).json();
    assert.deepEqual(
      (await read()).inputs.map((input: any) => input.source_id).sort(),
      sources
        .slice(0, 2)
        .map((s) => s.id)
        .sort(),
    );
    const initialDownload = await f.dispatch(link.url, { method: "GET", headers: {} });
    assert.equal(initialDownload.status,200);
    const client = await startMihomo(executable, join(temporary, mobile ? "mobile" : "desktop"), await initialDownload.text());
    t.after(() => client.close());
    if(process.env.PALSPROXY_SCREENSHOT_DIR) await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR, "friend-created-"+(mobile?"mobile":"desktop")+".png"),fullPage:true});
    await select([0, 2]);
    await page
      .getByRole("button", { name: "加入已有订阅", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("combobox", { name: "选择现有订阅", exact: true })
      .click();
    await page.getByRole("option", { name: prefix, exact: true }).click();
    await dialog.getByText("已包含，自动跳过 " + sources[0].name,{exact:true}).waitFor();
    await dialog.getByText("将新增 " + sources[2].name,{exact:true}).waitFor();
    await dialog
      .getByRole("button", { name: "添加并检查变更", exact: true })
      .click();
    await page.waitForURL((url: URL) => url.hash.includes("addSource="+sources[2].id));
    await page.getByRole("button", { name: "保存并更新", exact: true }).waitFor();
    assert.equal((await read()).inputs.length, 2);
    await page.getByRole("button", { name: "保存并更新", exact: true }).click();
    await page.waitForURL((url: URL) => !url.hash.includes("edit=1"));
    assert.deepEqual(
      (await read()).inputs.map((input: any) => input.source_id).sort(),
      sources.map((s) => s.id).sort(),
    );
    assert.equal(
      (
        await (
          await f.request("/subscriptions/" + id + "/link", "alice")
        ).json()
      ).url,
      link.url,
    );
    const downloaded = await f.dispatch(link.url, { method: "GET", headers: {} });
    assert.equal(downloaded.status, 200);
    const downloadedText = await downloaded.text();
    await client.reload(downloadedText);
    const configuration = parse(downloadedText);
    assert.equal(configuration.proxies.length, 3);
    assert.deepEqual(
      configuration.proxies.map(({ name }: { name: string }) =>
        /^N- (.+) \[[A-Za-z0-9_-]{43}\]$/.exec(name)?.[1],
      ).sort(),
      ["A", "B", "C"],
    );
    // Reopening source management revalidates its cached summary. A failed
    // authorization read must hide previously visible metadata.
    const manage = page.getByRole("button", {name:"管理来源",exact:true}).first();
    const summary = page.locator('[data-slot="source-usage"]');
    await page.reload();
    await manage.and(page.locator('[aria-expanded="false"]')).waitFor();
    await manage.click();
    await summary.getByText(sources[0].name,{exact:true}).waitFor();
    await summary.getByText(sources[2].name,{exact:true}).waitFor();
    await page.waitForLoadState("networkidle");
    await manage.click();
    await summary.waitFor({state:"hidden"});
    // Revoke the grant for both the picker list and the cached detail.
    const source = sources[0];
    const revoke = await f.request(
      "/sources/" + source.id,
      "bob",
      "PATCH",
      {
        name: source.name,
        record: source.record,
        status: source.status,
        sharing: { visibility: "private", groups: [], excluded_member_ids: [] },
      },
      { "If-Match": '"' + source.revision + '"' },
    );
    assert.equal(revoke.status, 200);
    await manage.click();
    await summary.getByRole("alert").first().waitFor();
    await page.getByText(source.name, { exact: true }).waitFor({ state: "detached" });
    await page.waitForLoadState("networkidle");
    if(process.env.PALSPROXY_SCREENSHOT_DIR) await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR, "friend-unavailable-"+(mobile?"mobile":"desktop")+".png"),fullPage:true});
    await client.close();
    await context.close();
  }
});
