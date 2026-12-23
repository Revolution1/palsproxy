import {
  activateWithKeyboard,
  assertAuditSurface,
  launchBrowser,
  spaContext,
} from "../fixtures/spa-browser.ts";

import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { rolloutURL } from "../../src/adapters/agent-rollout.ts";

for (const lang of ["zh-CN", "en"])
  test(`site settings save and cancel ${lang}`, async (t) => {
    const origin = "http://127.0.0.1:18831";
    const target = "0.1.1";
    const f = await circleFixture(t, {
      runtime: true, origin, backgroundRuntime: true, bundledAgentVersion: target,
    });
    const ns = f.env.BACKGROUND_RUNNER!;
    const stub = ns.get(ns.idFromName("agent-rollout"));
    const observation = {
      action: "observe", machine: "sample", target, boot: "before",
      version: "0.1.0", healthy: true, failed: false,
    };
    for (const last of [undefined, {
      code: "update_stage_failed", version: target, at: 123, detail: "checksum",
    }]) {
      const result = await stub.fetch(rolloutURL, {
        method: "POST", body: JSON.stringify({ ...observation, last }),
      });
      assert.equal(result.status, 200);
      await result.json();
    }
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const context = await spaContext(browser, f, origin, lang, "owner");
    const page = await context.newPage();
    await page.goto(origin + "/#/admin/site");
    const build = await page.evaluate(async () => (await fetch("/release.json")).json());
    const info = page.getByRole("region", {name:lang === "en" ? "Version information" : "版本信息"});
    await info.getByText(build.commit.slice(0,12),{exact:false}).waitFor();
    await page.locator("#site-description").fill("Friends only");
    const history = info.getByRole("button", {
      name: lang === "en" ? "Release notes" : "更新记录",
    });
    assert.equal(await info.getByRole("heading", { level: 3 }).count(), 0);
    await activateWithKeyboard(history);
    const notes = page.getByRole("dialog").getByRole("region");
    await notes.getByRole("heading").last().scrollIntoViewIfNeeded();
    assert.ok(await notes.evaluate((el: HTMLElement) =>
      el.scrollTop > 0 && el.getBoundingClientRect().bottom <= innerHeight
    ));
    await page.keyboard.press("Escape");
    await notes.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-haspopup") === "dialog");
    assert.ok((await info.innerText()).includes("v"+build.version));
    if (lang==="zh-CN") assert.ok((await page.locator(".sidebar-bottom").innerText()).includes("v"+build.version));
    assert.equal(await page.locator("#site-description").inputValue(), "Friends only");
    if (build.agent_version) {
      await info.getByRole("status").filter({ hasText: "SHA-256" }).waitFor();
      const retry = info.getByRole("button", {
        name: lang === "en" ? "Resume rollout" : "恢复逐台升级",
      });
      await activateWithKeyboard(retry);
      await info.getByRole("status").filter({
        hasText: lang === "en" ? "Rollout resumed" : "已恢复升级",
      }).waitFor();
      assert.equal(await page.locator("#site-description").inputValue(), "Friends only");
    }
    const preview = page.getByRole("button", {
      name: lang === "en" ? "Preview before saving" : "保存前预览",
      exact: true,
    });
    assert.equal(await preview.getAttribute("aria-expanded"), "false");
    await activateWithKeyboard(preview);
    const previewId = await preview.getAttribute("aria-controls");
    await page
      .locator('[id="' + previewId + '"]')
      .getByText("Friends only", { exact: true })
      .waitFor();
    assert.equal(
      (await (await f.request("/admin/site", "owner")).json()).description,
      "",
    );
    await activateWithKeyboard(preview);
    const actionBeforePreview = await page
      .getByRole("button", {
        name: lang === "en" ? "Save" : "保存",
        exact: true,
      })
      .evaluate(
        (button: HTMLElement, preview: HTMLElement | null) => {
          return !!(
            button.compareDocumentPosition(preview!) &
            Node.DOCUMENT_POSITION_FOLLOWING
          );
        },
        await preview.elementHandle(),
      );
    assert.equal(actionBeforePreview, true);
    await page.locator("#site-help_url").fill("https://example.invalid/help");
    await page.locator("#site-timezone").fill("UTC");
    await activateWithKeyboard(page.locator("#site-language"));
    await activateWithKeyboard(
      page.getByRole("option", { name: "English", exact: true }),
    );
    const saved = page.waitForResponse(
      (r: any) =>
        r.url().endsWith("/api/v1/admin/site") &&
        r.request().method() === "PATCH",
    );
    await activateWithKeyboard(
      page.getByRole("button", {
        name: lang === "en" ? "Save" : "保存",
        exact: true,
      }),
    );
    assert.equal((await saved).status(), 200);
    await page
      .locator("footer")
      .getByText("Friends only", { exact: true })
      .waitFor();
    assert.equal(
      await page.locator("footer a").getAttribute("href"),
      "https://example.invalid/help",
    );
    await page.reload();
    assert.equal(await page.locator("#site-timezone").inputValue(), "UTC");
    const beforeCancel = await (await f.request("/admin/site", "owner")).json();
    await page.locator("#site-description").fill("Unsaved draft");
    await activateWithKeyboard(
      page.getByRole("button", {
        name: lang === "en" ? "Cancel" : "取消",
        exact: true,
      }),
    );
    await activateWithKeyboard(
      page.getByRole("alertdialog").getByRole("button").last(),
    );
    await page.waitForFunction(
      () =>
        (document.querySelector("#site-description") as HTMLTextAreaElement)
          ?.value === "Friends only",
    );
    assert.equal(
      await page.evaluate(() => document.documentElement.lang),
      lang,
    );
    const afterCancel = await (await f.request("/admin/site", "owner")).json();
    assert.equal(afterCancel.revision, beforeCancel.revision);
    await page.evaluate(() => {
      (document.activeElement as HTMLElement)?.blur();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    await page.waitForFunction(() => window.scrollY === 0);
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        `admin-site-${lang}.png`,
      ),
      fullPage: true,
    });
    const defaults = await spaContext(browser, f, origin, "", "owner");
    const defaultPage = await defaults.newPage();
    await defaultPage.goto(origin + "/#/admin/site");
    await defaultPage.waitForFunction(
      () => document.documentElement.lang === "en",
    );
    await defaultPage.locator("#site-description").waitFor();
    assert.equal(
      await defaultPage.evaluate(() =>
        localStorage.getItem("palsproxy.language"),
      ),
      "",
    );
    await defaults.close();
    await assertAuditSurface(page);
    await context.close();
  });

test("admin can open Add server before naming a fetch proxy", async (t) => {
  const origin = "https://127.0.0.1:8443";
  const f = await circleFixture(t, { runtime: true, scriptExecution: true, origin });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await spaContext(browser, f, origin, "zh-CN", "owner");
  const page = await context.newPage();
  await page.goto(origin + "/#/admin/refresh-egresses");
  const panel = page.locator("#refresh-egresses");
  const add = panel.getByRole("button", { name: "添加服务器" });
  await add.click();
  const dialog = page.getByRole("dialog");
  const input = dialog.getByRole("textbox", { name: "服务器名称" });
  await input.fill("   ");
  await dialog.getByRole("button", { name: "生成安装命令" }).click();
  await dialog.getByText("请输入服务器名称。").waitFor();
  await input.fill("  示例一号  ");
  await input.press("Enter");
  await panel.getByText("示例一号", { exact: true }).waitFor();
  assert.ok((await panel.locator("#egress-install").inputValue()).includes("/api/install/egress.sh"));
  await add.click();
  await input.fill("示例一号");
  await input.press("Enter");
  await dialog.getByText("已存在同名服务器，请换一个名称。").waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal((await (await f.request("/admin/refresh-egresses", "owner")).json()).items.length, 1);
  await panel.getByRole("button",{name:"运行记录 · 示例一号"}).click();
  await dialog.getByText("最近 7 天暂无运行记录。").waitFor();
  await dialog.getByRole("link",{name:"管理审计"}).click();
  await page.locator(".event-row").getByText("添加抓取代理").waitFor();
  await page.getByRole("button",{name:"查看详情"}).first().click();
  await dialog.getByText("尚未添加").waitFor();
  await dialog.getByText("优先级 1 · 已启用 · 尚未配对").waitFor();
});
