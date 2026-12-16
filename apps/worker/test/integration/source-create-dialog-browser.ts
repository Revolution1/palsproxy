import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("source creation retains the library, uses a desktop dialog and full-screen mobile container, and guards closing", async t => {
  const origin = "http://127.0.0.1:18809", f = await circleFixture(t, {runtime: true, origin}), browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en", context = await spaContext(browser, f, origin, lang), page = await context.newPage();
    page.setDefaultTimeout(10000);
    let posts = 0;
    page.on("request", (r: any) => {if (r.method() === "POST" && r.url().endsWith("/sources")) posts++;});
    await page.goto(origin + "/#/sources?q=preserved");
    await page.getByRole("button", {name: en ? "Add source" : "添加来源", exact: true}).click();
    await page.waitForURL(/#\/sources\/new\?q=preserved$/);
    const dialog = page.getByRole("dialog", {name: en ? "Add source" : "添加来源", exact: true});
    await dialog.waitFor();
    assert.equal(await dialog.getByRole("combobox", {name: en ? "Refresh interval" : "刷新周期", exact: true}).innerText(), en ? "Every 6 hours" : "每 6 小时");
    await dialog.evaluate(async (el: Element) => { await Promise.allSettled(el.getAnimations().map(animation => animation.finished)); });
    const nameBox = await dialog.getByRole("textbox", {name: en ? "Source name" : "来源名称", exact: true}).boundingBox();
    const kinds = dialog.getByRole("group", { name: en ? "Source type" : "来源类型", exact: true });
    assert.equal(await kinds.getByRole("button").count(), 3);
    const typeBox = await kinds.getByRole("button", {pressed:true}).boundingBox();
    assert.ok(nameBox && typeBox && typeBox.y < nameBox.y);
    assert.equal(nameBox.height, en ? 44 : 36);
    if (!en) assert.equal((await kinds.getByRole("button").last().boundingBox())?.y, typeBox.y);
    const saveRect = await dialog.getByRole("button", {name: en ? "Save source" : "保存来源", exact: true}).boundingBox();
    assert.ok(saveRect && saveRect.y >= 0 && saveRect.y + saveRect.height <= (en ? 844 : 1000));
    await dialog.getByRole("button", {name: en ? "Help for Upstream subscription URL" : "上游订阅链接说明", exact: true}).click();
    await page.getByRole("tooltip").waitFor();
    assert.ok((await page.getByRole("tooltip").innerText()).includes("HTTPS"));
    await page.keyboard.press("Tab");
    await page.getByRole("tooltip").waitFor({state: "hidden"});
    const rect = await dialog.boundingBox();
    assert.ok(rect);
    if (en) {
      assert.equal(Math.round(rect.x), 0);
      assert.equal(Math.round(rect.y), 0);
      assert.equal(Math.round(rect.width), 390);
      assert.equal(Math.round(rect.height), 844);
    } else {
      assert.equal(Math.round(rect.width), 680);
      assert.equal(Math.round(rect.x), 380);
      assert.ok(rect.height <= 900);
    }
    await dialog.getByRole("textbox", {name: en ? "Source name" : "来源名称", exact: true}).fill("Protected draft");
    await page.keyboard.press("Escape");
    const confirmation = page.getByRole("alertdialog");
    await confirmation.waitFor();
    await confirmation.getByRole("button", {name: en ? "Keep editing" : "继续编辑", exact: true}).click();
    assert.equal(await dialog.getByRole("textbox", {name: en ? "Source name" : "来源名称", exact: true}).inputValue(), "Protected draft");
    await dialog.getByRole("button", {name: en ? "Close" : "关闭", exact: true}).click();
    await confirmation.getByRole("button", {name: en ? "Discard and leave" : "放弃修改并离开", exact: true}).click();
    await page.waitForURL(/#\/sources\?q=preserved$/);
    assert.equal(posts, 0);
    await page.goto(origin + "/#/sources/new?q=preserved");
    await dialog.waitFor();
    await page.reload();
    await dialog.waitFor();
    if (process.env.PALSPROXY_SCREENSHOT_DIR) await page.screenshot({animations:"disabled",path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `source-create-dialog-${lang}.png`)});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await dialog.getByRole("button", {name: en ? "Cancel" : "取消", exact: true}).click();
    await page.waitForURL(/#\/sources\?q=preserved$/);
    await page.waitForLoadState("networkidle");
    await context.close();
  }
});
