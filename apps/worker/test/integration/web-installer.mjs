import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { launchBrowser } from "../fixtures/spa-browser.ts";
import { installerCloud, form } from "../fixtures/installer-cloud.mjs";
import { buildWizard } from "../../../web/build-wizard.mjs";
import { startWizard } from "../../../../tools/web-installer.mjs";

const assets = await buildWizard();
const browser = await launchBrowser();
try {
  for (const mode of ["install", "adopt", "cancel"]) {
    const mobile = mode === "adopt";
    const { options, calls, cleanup } = installerCloud(mode === "install");
    if (mode === "cancel") {
      const request = options.request;
      options.request = async (...args) => {
        const response = await request(...args);
        return calls.revoke ? new Response(null, { status: 503 }) : response;
      };
    }
    const wizard = await startWizard({ ...options, assets });
    const context = await browser.newContext({
      proxy: { server: "http://127.0.0.1:1", bypass: "127.0.0.1" },
      locale: mobile ? "en-US" : "zh-CN",
      reducedMotion: "reduce",
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1100, height: 880 },
    });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(7000);
      const capture = async (name) => {
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        if (process.env.PP_WIZARD_SCREENSHOTS)
          await page.screenshot({
            path: join(process.env.PP_WIZARD_SCREENSHOTS, name + ".png"),
            fullPage: true,
          });
      };
      const button = (name) => page.getByRole("button", { name, exact: true });
      const origin = new URL(wizard.url).origin;
      assert.equal((await fetch(origin)).status, 403);
      await context.route(/^https:/, async (route) => {
        const url = new URL(route.request().url());
        assert.ok(
          ["dash.cloudflare.com", "api.supabase.com"].includes(url.hostname),
        );
        const back = new URL(url.searchParams.get("redirect_uri"));
        assert.equal(back.origin, origin);
        back.search = new URLSearchParams({
          state: url.searchParams.get("state"),
          code: "example",
        });
        await route.fulfill({
          contentType: "text/html",
          body: '<meta http-equiv="refresh" content="0;url=' + back.href + '">',
        });
      });
      await page.goto(wizard.url);
      await button(mobile ? "Install a new site" : "安装新站").waitFor();
      const post = async (action, source = origin) =>
        context.request.post(origin + "/action", {
          headers: { origin: source },
          data: { action },
        });
      assert.equal(
        (await post("cancel", "https://example.invalid")).status(),
        403,
      );
      assert.equal((await post("apply")).status(), 400);
      if (mode === "install") await capture("start");
      await button(
        mobile
          ? "Connect an existing site"
          : mode === "install"
            ? "安装新站"
            : "接管已有站点",
      ).click();
      await button("Cloudflare").click();
      await button(
        mobile ? "Cloudflare · Connected" : "Cloudflare · 已连接",
      ).waitFor();
      if (mode === "cancel") {
        await button("取消并撤权").click();
        await page.getByText("已取消，未部署。").waitFor();
        await page.getByText(/手动撤销剩余授权/).waitFor();
        assert.equal(calls.revoke, 1);
        assert.equal(existsSync(options.home), false);
        continue;
      }
      await button("Supabase").click();
      for (const [name, value] of Object.entries(form)) {
        if (mobile && !["account", "worker", "origin"].includes(name)) continue;
        await page.locator("#" + name).fill(value);
      }
      await button(mobile ? "Preview" : "预检").click();
      const apply = button(mobile ? "Save settings" : "确认安装");
      await apply.waitFor();
      assert.equal(await apply.isDisabled(), true);
      assert.equal(existsSync(options.home), false);
      assert.equal((await post("apply")).status(), 400);
      await page.getByRole("checkbox").click();
      await capture(mode);
      await apply.click();
      await page
        .getByRole("link", { name: mobile ? "Open site" : "打开站点" })
        .waitFor();
      assert.equal((await post("apply")).status(), 400);
      assert.equal(calls.revoke, 2);
      assert.equal(calls.upload, mobile ? 0 : 1);
      assert.equal(calls.write, calls.upload);
      console.log(mode, "OK");
    } finally {
      await context.close();
      await wizard.close();
      await wizard.closed;
      cleanup();
    }
  }
} finally {
  await browser.close();
}
