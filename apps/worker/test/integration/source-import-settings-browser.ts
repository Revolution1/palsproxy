import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { Response, type Request } from "miniflare";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("import format changes refresh automatically, folded settings preserve drafts and mismatches retain valid nodes in Chinese desktop and English mobile", async (t) => {
  const origin = "http://127.0.0.1:18805";
  let fetches = 0;
  const uri =
    "ss://" +
    btoa("aes-128-gcm:synthetic-format-browser") +
    "@edge.example.invalid:443#Format%20node";
  const f = await circleFixture(t, {
      runtime: true,
      origin,

      outboundService: async (req: Request) => {
        assert.equal(req.method, "GET");
        fetches++;
        return new Response(uri);
      },
    }),
    browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors: string[] = [];
    let puts = 0;
    page.on("pageerror", (e: Error) => errors.push(e.message));
    page.on("request", (r: any) => {
      if (r.method() === "PUT" && r.url().endsWith("/import-settings")) puts++;
    });
    await page.goto(`${origin}/#/sources/new`);
    await page
      .getByRole("textbox", {
        name: en ? "Source name" : "来源名称",
        exact: true,
      })
      .fill("Specified format " + lang);
    await page
      .locator("#upstream-url")
      .fill(
        "https://upstream.example.invalid/sub?token=synthetic-format-" + lang,
      );
    const formatName = en ? "Input format" : "输入格式",
      clash = en ? "Clash YAML / JSON" : "Clash YAML / JSON",
      uriLabel = en ? "URI node list" : "URI 节点列表",
      auto = en ? "Auto-detect" : "自动识别";
    const choose = async (scope: any, label: string) => {
      await scope
        .getByRole("combobox", { name: formatName, exact: true })
        .click();
      await page.getByRole("option", { name: label, exact: true }).click();
    };
    await choose(page, clash);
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
      .getByRole("combobox", {
        name: en ? "Source type" : "来源类型",
        exact: true,
      })
      .click();
    await page
      .getByRole("option", {
        name: en ? "Import subscription URL" : "导入订阅链接",
        exact: true,
      })
      .click();
    assert.equal(
      await page
        .getByRole("combobox", { name: formatName, exact: true })
        .innerText(),
      clash,
    );
    await page
      .getByRole("button", {
        name: en ? "Save source" : "保存来源",
        exact: true,
      })
      .click();
    await page.waitForURL(/#\/sources\/[a-f0-9-]+$/);
    const id = page.url().split("#/sources/")[1];
    const current = async () =>
      (await f.request(`/sources/${id}`, "alice")).json();
    await page
      .getByText(en ? "Sync failed" : "同步失败", { exact: true })
      .waitFor();
    const initial = await current();
    assert.equal(initial.remote.input_format, "clash");
    assert.equal(initial.remote.format, null);
    assert.equal(initial.nodes.length, 0);
    const showSettings = async () => {
      await page
        .getByRole("button", {
          name: en ? "Import settings" : "导入设置",
          exact: true,
        })
        .click();
    };
    await showSettings();
    const section = page
      .getByRole("heading", {
        name: en ? "Import settings" : "导入设置",
        exact: true,
      })
      .locator("..");
    const save = section.getByRole("button", {
        name: en
          ? /^Save (?:import settings|and refresh)$/
          : /^保存(?:导入设置|并刷新)$/,
        exact: true,
      }),
      cancel = section.getByRole("button", {
        name: en ? "Cancel" : "取消",
        exact: true,
      });
    const discard = async () => {
      await page
        .getByRole("alertdialog")
        .getByRole("button", {
          name: en ? "Discard and leave" : "放弃修改并离开",
          exact: true,
        })
        .click();
    };
    await choose(section, uriLabel);
    await cancel.click();
    await discard();
    assert.equal(puts, 0);
    assert.equal(
      await section
        .getByRole("combobox", { name: formatName, exact: true })
        .innerText(),
      clash,
    );
    await choose(section, uriLabel);
    await showSettings();
    await showSettings();
    assert.equal(
      await section
        .getByRole("combobox", { name: formatName, exact: true })
        .innerText(),
      uriLabel,
    );
    const before = fetches;
    await save.click();
    await page
      .getByText(en ? "Sync succeeded" : "同步成功", { exact: true })
      .waitFor();
    const saved = await current();
    assert.equal(puts, 1);
    assert.equal(fetches, before + 1);
    assert.equal(saved.remote.input_format, "uri");
    assert.notEqual(saved.snapshot_id, initial.snapshot_id);
    assert.equal(saved.remote.format, "uri");
    await page.reload();
    await showSettings();
    await page
      .getByRole("heading", {
        name: en ? "Import settings" : "导入设置",
        exact: true,
      })
      .waitFor();
    assert.equal(
      await section
        .getByRole("combobox", { name: formatName, exact: true })
        .innerText(),
      uriLabel,
    );
    const ready = await current();
    assert.equal(ready.nodes.length, 1);
    assert.equal(ready.remote.format, "uri");
    assert.equal(fetches, before + 1);
    await choose(section, clash);
    if (en)
      await page
        .getByRole("button", { name: "Open navigation", exact: true })
        .click();
    await page
      .getByRole("link", {
        name: en ? "My subscriptions" : "我的订阅",
        exact: true,
      })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", {
        name: en ? "Keep editing" : "继续编辑",
        exact: true,
      })
      .click();
    assert.equal(
      await section
        .getByRole("combobox", { name: formatName, exact: true })
        .innerText(),
      clash,
    );
    assert.equal(puts, 1);
    assert.equal(
      (
        await f.request(
          `/sources/${id}/import-settings`,
          "alice",
          "PUT",
          { input_format: "uri", refresh_interval_seconds: 3600 },
          { "If-Match": `"${ready.revision}"` },
        )
      ).status,
      200,
    );
    await save.click();
    await section
      .getByText(
        en
          ? "This resource changed. Your draft is preserved."
          : "资源已有更新，草稿已保留",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      await section
        .getByRole("combobox", { name: formatName, exact: true })
        .innerText(),
      clash,
    );
    await section
      .getByRole("button", {
        name: en ? "Review and keep draft" : "检查后保留草稿",
        exact: true,
      })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", {
        name: en ? "Review and keep draft" : "检查后保留草稿",
        exact: true,
      })
      .click();
    assert.equal(puts, 2);
    assert.equal(fetches, before + 1);
    await save.click();
    await section.getByRole("status").waitFor();
    assert.equal(puts, 3);
    await page
      .getByText(en ? "Sync failed" : "同步失败", { exact: true })
      .waitFor();
    assert.equal(fetches, before + 2);
    const failed = await current();
    assert.equal(failed.snapshot_id, ready.snapshot_id);
    assert.deepEqual(failed.nodes, ready.nodes);
    assert.equal(failed.remote.input_format, "clash");
    assert.equal(failed.remote.format, "uri");
    assert.equal(failed.remote.last_error, "source_format_mismatch");
    if (process.env.PALSPROXY_SCREENSHOT_DIR) {
      await page.locator("main").focus();
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-import-settings-${lang}.png`,
        ),
        fullPage: true,
      });
    }
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.deepEqual(errors, []);
    await context.close();
  }
});
