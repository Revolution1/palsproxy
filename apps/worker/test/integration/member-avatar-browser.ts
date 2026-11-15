import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { encode } from "fast-png";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("avatar draft, cancel, failed save, persistence, circle visibility and removal work in both languages", async (t) => {
  const origin = "http://127.0.0.1:18844";
  const f = await circleFixture(t, { runtime: true, origin });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const data = new Uint8Array(96 * 96 * 4);
  for (let i = 0; i < data.length; i += 4) {
    const light =
      (Math.floor(i / 4 / 96 / 24) + Math.floor(((i / 4) % 96) / 24)) % 2;
    data.set(light ? [215, 215, 215, 255] : [60, 60, 60, 255], i);
  }
  const upload = {
    name: "avatar.png",
    mimeType: "image/png",
    buffer: Buffer.from(encode({ width: 96, height: 96, channels: 4, data })),
  };
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(origin + "/#/settings/account");
    const input = page.getByLabel(en ? "Profile photo" : "头像", {
      exact: true,
    });
    const form = page.locator("form").filter({ has: input });
    const save = form.getByRole("button", {
      name: en ? "Save" : "保存",
      exact: true,
    });
    const cancel = form.getByRole("button", {
      name: en ? "Cancel changes" : "取消修改",
      exact: true,
    });
    await input.waitFor({ state: "attached" });
    let writes = 0;
    page.on("request", (r: any) => {
      if (r.url().endsWith("/api/v1/me") && r.method() === "PATCH") writes++;
    });
    const chooser = page.waitForEvent("filechooser");
    await form.getByRole("button", {name: en ? "Choose photo" : "选择图片", exact: true}).click();
    await (await chooser).setFiles(upload);
    await form.locator("img").waitFor();
    await cancel.click();
    assert.equal(await form.locator("img").count(), 0);
    assert.equal(writes, 0);
    await input.setInputFiles({
      name: "bad.svg",
      mimeType: "image/svg+xml",
      buffer: Buffer.from("<svg/>"),
    });
    await form.getByRole("alert").waitFor();
    assert.equal(writes, 0);
    await input.setInputFiles(upload);
    await form.locator("img").waitFor();
    let fail = true;
    await page.route(origin + "/api/v1/me", (route: any) => {
      if (fail) {
        fail = false;
        return route.abort("failed");
      }
      return route.fallback();
    });
    await save.click();
    await form.getByRole("alert").waitFor();
    assert.equal(await form.locator("img").count(), 1);
    const response = page.waitForResponse(
      (r: any) =>
        r.url().endsWith("/api/v1/me") && r.request().method() === "PATCH",
    );
    await save.click();
    assert.equal((await response).status(), 200);
    await page.waitForLoadState("networkidle");
    await page.reload();
    await form.locator("img").waitFor();
    assert.equal(
      await form
        .locator("img")
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
      96,
    );
    await form.scrollIntoViewIfNeeded();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => window.scrollY === 0);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `avatar-form-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    const other = await spaContext(browser, f, origin, lang, "bob");
    const reader = await other.newPage();
    await reader.goto(origin + "/#/circle?q=alice");
    await reader.locator("article img").waitFor();
    await reader
      .getByRole("button", {
        name: en ? "View profile & shares" : "查看资料与分享",
        exact: true,
      })
      .click();
    const drawer = reader.getByRole("dialog", { name: "alice", exact: true });
    await drawer.locator("img").waitFor();
    assert.equal(
      await drawer
        .locator("img")
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
      96,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await reader.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `avatar-drawer-${lang}.png`,
        ),
        animations: "disabled",
      });
    await other.close();
    await form
      .getByRole("button", {
        name: en ? "Remove photo" : "移除头像",
        exact: true,
      })
      .click();
    await cancel.click();
    await form.locator("img").waitFor();
    await form
      .getByRole("button", {
        name: en ? "Remove photo" : "移除头像",
        exact: true,
      })
      .click();
    const removed = page.waitForResponse(
      (r: any) =>
        r.url().endsWith("/api/v1/me") && r.request().method() === "PATCH",
    );
    await save.click();
    assert.equal((await removed).status(), 200);
    await page.waitForLoadState("networkidle");
    await page.reload();
    await input.waitFor({ state: "attached" });
    assert.equal(await form.locator("img").count(), 0);
    await context.close();
  }
});
