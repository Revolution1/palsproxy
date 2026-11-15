import { activateWithKeyboard, launchBrowser, spaContext, assertAuditSurface } from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";


test("a member edits a public bio and other members read it as text", async (t) => {
  const origin = "http://127.0.0.1:18840";
  const f = await circleFixture(t, { runtime: true, origin });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en";
    const context = await spaContext(browser, f, origin, language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const bioText = en
      ? "I share travel connections.\n<script>window.untrustedBio = true</script>"
      : "喜欢旅行，分享自己的连接。\n<script>window.untrustedBio = true</script>";
    await page.goto(origin + "/#/settings/account");
    const bio = page.getByRole("textbox", {
      name: en ? "Bio" : "个人简介",
      exact: true,
    });
    await bio.waitFor();
    const original = await bio.inputValue();
    let writes = 0;
    page.on("request", (request: any) => {
      if (request.url().endsWith("/api/v1/me") && request.method() === "PATCH")
        writes++;
    });
    await bio.fill("Discard this draft");
    await activateWithKeyboard(
      page.getByRole("button", {
        name: en ? "Cancel changes" : "取消修改",
        exact: true,
      }),
    );
    assert.equal(await bio.inputValue(), original);
    assert.equal(writes, 0);
    await bio.fill(bioText);
    const form = page.locator("form").filter({ has: bio });
    const saved = page.waitForResponse(
      (response: any) =>
        response.url().endsWith("/api/v1/me") &&
        response.request().method() === "PATCH",
    );
    await activateWithKeyboard(
      form.getByRole("button", { name: en ? "Save" : "保存", exact: true }),
    );
    assert.equal((await saved).status(), 200);
    assert.equal(writes, 1);
    await page.waitForLoadState("networkidle");
    await page.reload();
    await bio.waitFor();
    assert.equal(await bio.inputValue(), bioText);
    await bio.scrollIntoViewIfNeeded();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `member-bio-form-${language}.png`,
        ),
        animations: "disabled",
      });
    await page.goto(origin + "/#/circle?q=alice");
    await page.getByText(bioText, { exact: true }).waitFor();
    assert.equal(
      await page.evaluate(() => (window as any).untrustedBio),
      undefined,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `member-bio-${language}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    await assertAuditSurface(page);
    await context.close();
    const other = await spaContext(browser, f, origin, language, "bob");
    const reader = await other.newPage();
    await reader.goto(origin + "/#/circle?q=alice");
    await reader.getByText(bioText, { exact: true }).waitFor();
    assert.equal(
      await reader.evaluate(() => (window as any).untrustedBio),
      undefined,
    );
    await assertAuditSurface(reader);
    await other.close();
  }
});
