import { afterSourceInterval } from "../fixtures/source-interval.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { Response, type Request } from "miniflare";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("upstream header forms validate, preserve/replace/clear without echoing saved values and explicitly clear when replacing an origin", async (t) => {
  const origin = "http://127.0.0.1:18806",
    calls: any[] = [],
    uri =
      "ss://" +
      btoa("aes-128-gcm:synthetic-browser-node") +
      "@edge.example.invalid:443#Node";
  const f = await circleFixture(t, {
      runtime: true,
      origin,
      
      
      outboundService: async (req: Request) => {
        calls.push({url:req.url, upstream_headers:Object.fromEntries(["Authorization","User-Agent","Accept"].flatMap(name => {const value=req.headers.get(name);return value && value !== "PalsProxy/0.1" && value !== "text/plain, application/octet-stream;q=0.8" && value !== "application/yaml, text/yaml, text/plain;q=0.8, application/json;q=0.5" ? [[name,value]] : [];}))});
        return new Response(
          uri,
        );
      },
    }),
    browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors: string[] = [],
      writes: any[] = [];
    page.on("pageerror", (e: Error) => errors.push(e.message));
    page.on("request", (r: any) => {
      if (
        ["POST", "PUT"].includes(r.method()) &&
        /\/sources(?:$|\/[^/]+\/(?:import-settings|upstream)$)/.test(
          new URL(r.url()).pathname,
        )
      )
        writes.push({
          path: new URL(r.url()).pathname,
          body: r.postDataJSON(),
        });
    });
    const title = en ? "Optional: upstream headers" : "可选：上游请求头",
      action = en ? "Header action" : "请求头操作",
      replace = en ? "Re-enter and replace all" : "重新填写并替换全部",
      clear = en ? "Clear all custom headers" : "清空全部自定义请求头";
    const choose = async (scope: any, label: string) => {
      await scope.getByRole("combobox", { name: action, exact: true }).click();
      await page.getByRole("option", { name: label, exact: true }).click();
    };
    await page.goto(origin + "/#/sources/new");
    await page.getByRole("button", {name: en ? "Advanced sync settings · format and headers" : "高级同步设置 · 格式与请求头", exact: true}).click();
    await page
      .getByRole("textbox", {
        name: en ? "Source name" : "来源名称",
        exact: true,
      })
      .fill("Header source " + lang);
    await page
      .locator("#upstream-url")
      .fill(
        "https://upstream.example.invalid/sub?token=synthetic-browser-" + lang,
      );
    await page.getByRole("button", { name: title, exact: true }).click();
    await choose(page, replace);
    await page
      .getByLabel("User-Agent", { exact: true })
      .fill("Synthetic-Browser/1");
    await page.getByLabel("Accept", { exact: true }).fill("text/plain");
    await page.getByLabel("Authorization", { exact: true }).fill("中");
    const saveSource = page.getByRole("button", {
      name: en ? "Save source" : "保存来源",
      exact: true,
    });
    await page.getByRole("button", {name: en ? "Advanced sync settings · format and headers" : "高级同步设置 · 格式与请求头", exact: true}).click();
    await saveSource.click();
    assert.equal(writes.length, 0);
    assert.equal(
      await page
        .getByLabel("Authorization", { exact: true })
        .getAttribute("aria-invalid"),
      "true",
    );
    const secret = "Bearer synthetic-browser-" + lang;
    await page.getByLabel("Authorization", { exact: true }).fill(secret);
    await page
      .getByRole("button", {
        name: en ? "Enter nodes manually" : "手动填写节点",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: en ? "Import subscription URL" : "导入订阅链接",
        exact: true,
      })
      .click();
    await page.getByRole("button", { name: title, exact: true }).click();
    assert.equal(
      await page.getByLabel("Authorization", { exact: true }).inputValue(),
      secret,
    );
    await saveSource.click();
    await page.waitForURL(/#\/sources\/[a-f0-9-]+$/);
    await page
      .getByText(en ? "Sync succeeded" : "同步成功", { exact: true })
      .waitFor();
    const id = page.url().split("#/sources/")[1],
      current = async () => (await f.request(`/sources/${id}`, "alice")).json();
    assert.equal(writes[0].body.upstream_headers.Authorization, secret);
    assert.equal(calls.at(-1).upstream_headers.Authorization, secret);
    const settings = page.getByRole("button", {name: en?"Import settings":"导入设置",exact:true});
    await settings.click();
    const section = page
        .getByRole("heading", {
          name: en ? "Import settings" : "导入设置",
          exact: true,
        })
        .locator(".."),
      save = section.getByRole("button", {
        name: en ? "Save and refresh" : "保存并刷新",
        exact: true,
      });
    await section.getByRole("button", { name: title, exact: true }).click();
    assert.equal(
      await section.getByLabel("Authorization", { exact: true }).count(),
      0,
    );
    assert.ok((await section.innerText()).includes("Authorization"));
    assert.ok(!(await section.innerText()).includes(secret));
    await section
      .getByRole("combobox", {
        name: en ? "Input format" : "输入格式",
        exact: true,
      })
      .click();
    await page
      .getByRole("option", {
        name: en ? "URI node list" : "URI 节点列表",
        exact: true,
      })
      .click();
    const before = calls.length;
    const saveAndRefresh = async () => {
      await afterSourceInterval(f.env, id);
      const savedSettings = page.waitForResponse(
        (r:any) => r.url().endsWith("/import-settings") && r.request().method() === "PUT",
      );
      await save.click();
      assert.equal((await savedSettings).status(), 200);
      await section.getByRole("status").waitFor();
      await page.getByText(en ? "Sync succeeded" : "同步成功", {exact:true}).waitFor();
    };
    await saveAndRefresh();
    assert.equal("upstream_headers" in writes.at(-1).body, false);
    assert.equal(calls.length, before + 1);
    await choose(section, replace);
    assert.equal(
      await section.getByLabel("Authorization", { exact: true }).inputValue(),
      "",
    );
    const changed = "Bearer synthetic-replaced-" + lang;
    await section.getByLabel("Authorization", { exact: true }).fill(changed);
    await saveAndRefresh();
    assert.deepEqual(writes.at(-1).body.upstream_headers, {
      Authorization: changed,
    });
    await afterSourceInterval(f.env, id);
    const refreshed = page.waitForResponse(
      (r: any) =>
        r.url().endsWith("/refresh") && r.request().method() === "POST",
    );
    await page
      .getByRole("button", {
        name: en ? "Refresh upstream" : "刷新上游",
        exact: true,
      })
      .click();
    assert.equal((await refreshed).status(), 200);
    await page
      .getByText(en ? "Sync succeeded" : "同步成功", { exact: true })
      .waitFor();
    assert.deepEqual(calls.at(-1).upstream_headers, { Authorization: changed });
    await page.reload();
    await settings.click();
    await section.getByRole("button", { name: title, exact: true }).click();
    await choose(section, replace);
    await section
      .getByLabel("Accept", { exact: true })
      .fill("application/json");
    const writeCount = writes.length;
    await section
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", {
        name: en ? "Discard and leave" : "放弃修改并离开",
        exact: true,
      })
      .click();
    assert.equal(writes.length, writeCount);
    await page.getByRole("button", { name: en ? "More actions" : "更多操作", exact: true }).click();
    await page.getByRole("menuitem", {
        name: en ? "Replace upstream URL" : "更换上游链接",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog"),
      urlInput = dialog.locator("#upstream-url"),
      urlSave = dialog.getByRole("button", {
        name: en ? "Save" : "保存",
        exact: true,
      });
    await urlInput.fill(
      "https://other.example.invalid/sub?token=synthetic-" + lang,
    );
    await afterSourceInterval(f.env, id);
    const callsBeforeReplace = calls.length;
    await urlSave.click();
    await dialog.getByRole("alert").waitFor();
    assert.equal(
      await urlInput.inputValue(),
      "https://other.example.invalid/sub?token=synthetic-" + lang,
    );
    assert.equal(calls.length, callsBeforeReplace);
    await dialog.getByRole("button", { name: title, exact: true }).click();
    await choose(dialog, clear);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-headers-${lang}.png`,
        ),
        fullPage: false,
      });
    await afterSourceInterval(f.env, id);
    await urlSave.click();
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(calls.at(-1).upstream_headers, {});
    assert.deepEqual((await current()).remote.header_names, []);
    assert.ok(!(await page.locator("main").innerText()).includes(changed));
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
