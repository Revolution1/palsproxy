import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { recommendationsURL } from "@palsproxy/contracts";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

const record = JSON.parse(readFileSync("pp.recommended.json", "utf8"));
const catalog = {
  ...record,
  recommended:
    record.deployments.find((d: { withdrawn?: unknown }) => !d.withdrawn)
      ?.deployment_commit ?? null,
};
for (const lang of ["zh-CN", "en"]) {
  test("recommended versions in settings and setup " + lang, async (t) => {
    const origin = "http://127.0.0.1:18831";
    const f = await circleFixture(t, { runtime: true, origin });
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const context = await spaContext(browser, f, origin, lang, "owner");
    let reads = 0;
    await context.route(recommendationsURL, async (route: any) => {
      const headers = await route.request().allHeaders();
      assert.ok(!headers.referer && !headers.cookie && !headers.authorization);
      const attempt = ++reads;
      if (attempt === 1) return route.fulfill({ status: 503 });
      return route.fulfill({
        json: attempt === 3 ? { ...catalog, recommended: null } : catalog,
        headers: { "access-control-allow-origin": "*" },
      });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const en = lang === "en";
    const button = page.getByRole("button", {
      name: en ? "Check recommended version" : "检查推荐版本",
    });
    const paused = en ? "Recommendations are paused" : "目前暂停推荐";
    const expected = catalog.recommended
      ? en
        ? "Recommended · Panel"
        : "推荐版本 · 面板"
      : paused;
    await page.goto(origin + "/#/admin/site");
    await button.waitFor();
    assert.equal(reads, 0);
    await page.locator("#site-description").fill("Unsaved changes");
    await button.click();
    await page
      .getByRole("button", {
        name: en ? "Check again" : "重新检查",
        exact: true,
      })
      .click();
    await page.getByText(expected, { exact: false }).waitFor();
    assert.equal(
      await page.locator("#site-description").inputValue(),
      "Unsaved changes",
    );
    if (process.env.PALSPROXY_UI_AUDIT === "1")
      await page
        .getByRole("region", { name: en ? "Version information" : "版本信息" })
        .screenshot({ path: "work/recommend-1224/settings-" + lang + ".png" });
    await button.click();
    await page.getByText(paused, { exact: false }).waitFor();
    assert.equal(reads, 3);
    const status = {
      initialized: false,
      site_name: null,
      default_language: lang,
      authentication: "available",
      setup_available: true,
    };
    await context.route(origin + "/api/v1/auth/bootstrap", (route: any) =>
      route.fulfill({ json: { status, methods: null, session: null } }),
    );
    await context.route(origin + "/api/v1/system/status", (route: any) =>
      route.fulfill({ json: status }),
    );
    await page.goto(origin + "/");
    await page.reload();
    await page.locator("#site-name").fill("Existing draft");
    await button.click();
    await page.getByText(expected, { exact: false }).waitFor();
    assert.equal(
      await page.locator("#site-name").inputValue(),
      "Existing draft",
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (process.env.PALSPROXY_UI_AUDIT === "1")
      await page.screenshot({
        path: "work/recommend-1224/setup-" + lang + ".png",
        fullPage: true,
      });
    await context.close();
  });
}
