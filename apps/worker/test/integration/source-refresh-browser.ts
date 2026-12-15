import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("periodic source creation and settings work in Chinese desktop and English mobile", async (t) => {
  const origin = "http://127.0.0.1:18806",
    f = await circleFixture(t, { runtime: true, origin }),
    browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors: string[] = [];
    page.on("pageerror", (e: Error) => errors.push(e.message));
    const choose = async (label: string) => {
      await page
        .getByRole("combobox", {
          name: en ? "Refresh interval" : "刷新周期",
          exact: true,
        })
        .click();
      await page.getByRole("option", { name: label, exact: true }).click();
    };
    const screenshot = async (name: string) => {
      await page.locator("main").focus();
      await page
        .locator("main")
        .evaluate((element: HTMLElement) => element.blur());
      await page.evaluate(() => window.scrollTo(0, 0));
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `source-refresh-${name}-${lang}.png`,
          ),
          fullPage: true,
        });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
    };
    await page.goto(origin + "/#/sources/new");
    await page
      .getByRole("button", {
        name: en ? "Advanced sync settings · format and headers" : "高级同步设置 · 格式与请求头",
        exact: true,
      })
      .click();
    await page
      .getByRole("textbox", {
        name: en ? "Source name" : "来源名称",
        exact: true,
      })
      .fill("Periodic " + lang);
    await page.locator("#upstream-url").fill("https://example.invalid/" + lang);
    await choose(en ? "Every 6 hours" : "每 6 小时");
    await screenshot("create");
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
    await section.waitFor();
    assert.equal((await current()).remote.refresh.interval_seconds, 21600);
    const save = section.getByRole("button", {
      name: en ? "Save import settings" : "保存导入设置",
      exact: true,
    });
    await choose(en ? "Manual refresh" : "手动刷新");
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
    assert.equal((await current()).remote.refresh.interval_seconds, 21600);
    assert.equal(await save.isDisabled(), true);
    await choose(en ? "Every hour" : "每小时");
    const response = page.waitForResponse(
      (r: any) =>
        r.url().endsWith("/import-settings") && r.request().method() === "PUT",
    );
    await save.click();
    assert.equal((await response).status(), 200);
    await page
      .getByText(
        en
          ? "Configured interval: Every hour, authorization through an ongoing owner delegation."
          : "已配置每小时，授权方式为所有者持续委托。",
        { exact: true },
      )
      .waitFor();
    await page.reload();
    await showSettings();
    await section.waitFor();
    assert.equal((await current()).remote.refresh.interval_seconds, 3600);
    assert.equal(
      await page
        .getByRole("combobox", {
          name: en ? "Refresh interval" : "刷新周期",
          exact: true,
        })
        .innerText(),
      en ? "Keep current settings" : "保留当前设置",
    );
    await screenshot("settings");
    // Revoke a real Key delegation through the API, then recover through the UI.
    const key = await f.createKey("alice");
    const revision = (await current()).revision;
    assert.equal(
      (
        await f.request(
          `/sources/${id}/import-settings`,
          key.token,
          "PUT",
          {
            input_format: "auto",
            refresh_interval_seconds: 3600,
          },
          { "If-Match": '"' + revision + '"' },
        )
      ).status,
      200,
    );
    assert.equal(
      (await f.request(`/api-keys/${key.key.id}/revoke`, "alice", "POST", {}))
        .status,
      200,
    );
    await page.reload();
    await showSettings();
    const blocked = page.getByText(
      en
        ? "Periodic refresh is blocked. Check the account and source configuration, then choose an interval and save to reauthorize."
        : "周期已阻断。检查账户与来源配置，选择周期并保存以重新授权。",
      { exact: true },
    );
    await blocked.waitFor();
    await screenshot("blocked");
    assert.equal(await save.isDisabled(), true);
    await choose(en ? "Every 6 hours" : "每 6 小时");
    const settingsURL = origin + `/api/v1/sources/${id}/import-settings`;
    await page.route(
      settingsURL,
      async (route: any) => {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "storage_unavailable",
              message: "Unavailable",
              retryable: true,
            },
          }),
        });
      },
      { times: 1 },
    );
    const failed = page.waitForResponse(
      (r: any) => r.url() === settingsURL && r.status() === 503,
    );
    await save.click();
    await failed;
    await section.getByRole("alert").waitFor();
    assert.equal((await current()).remote.refresh.status, "blocked");
    assert.equal(
      await page
        .getByRole("combobox", {
          name: en ? "Refresh interval" : "刷新周期",
          exact: true,
        })
        .innerText(),
      en ? "Every 6 hours" : "每 6 小时",
    );
    await page.waitForFunction(
      (label: string) =>
        Array.from(document.querySelectorAll<HTMLButtonElement>("button")).some(
          (button) => button.textContent?.trim() === label && !button.disabled,
        ),
      en ? "Save import settings" : "保存导入设置",
    );
    await screenshot("save-failed");
    const recovered = page.waitForResponse(
      (r: any) => r.url() === settingsURL && r.status() === 200,
    );
    await save.click();
    await recovered;
    await page
      .getByText(
        en
          ? "Configured interval: Every 6 hours, authorization through an ongoing owner delegation."
          : "已配置每 6 小时，授权方式为所有者持续委托。",
        { exact: true },
      )
      .waitFor();
    assert.equal((await current()).remote.refresh.status, "active");
    assert.equal((await current()).remote.refresh.authorization, "owner");

    await choose(en ? "Manual refresh" : "手动刷新");
    const disabled = page.waitForResponse(
      (r: any) =>
        r.url().endsWith("/import-settings") && r.request().method() === "PUT",
    );
    await save.click();
    assert.equal((await disabled).status(), 200);
    assert.equal((await current()).remote.refresh.status, "disabled");
    await page
      .getByText(en ? "Currently refreshed manually." : "当前为手动刷新。", {
        exact: true,
      })
      .waitFor();
    await page.waitForLoadState("networkidle");
    assert.deepEqual(errors, []);
    await context.close();
  }
});
