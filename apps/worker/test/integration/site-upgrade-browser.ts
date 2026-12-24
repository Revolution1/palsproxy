import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import type { SiteUpgrade } from "@palsproxy/contracts";

test("owner sees manual fallback, confirms once, reopens progress and stops on uncertainty", async (t) => {
  const origin = "http://127.0.0.1:18832";
  const f = await circleFixture(t, { runtime: true, origin });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const path = "/admin/site-upgrade";
  for (const who of ["admin", "alice"])
    assert.equal((await f.request(path, who)).status, 403);
  const source = {
    panel: { version: "1.0.0", commit: "a".repeat(40) },
    agent: { version: "1.0.0", commit: "b".repeat(40) },
    deployment_sha256: "1".repeat(64),
    tool_commit: "2".repeat(40),
    worker_version: crypto.randomUUID(),
  };
  const plan = {
    worker_sha256: "5".repeat(64),
    source,
    previous: null,
    target: {
      panel: { version: "1.0.1", commit: "c".repeat(40) },
      agent: source.agent,
      deployment_commit: "3".repeat(40),
      deployment_sha256: "4".repeat(64),
    },
  };
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang, "owner");
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(origin + "/#/admin/site");
    await page
      .getByRole("link", { name: en ? "Versions and updates" : "版本与更新" })
      .click();
    await page
      .getByText(
        en ? "One-click updates are unavailable" : "此站点或升级路径尚未开通",
        { exact: false },
      )
      .waitFor();
    await page.getByText(/D1/).first().waitFor();
    assert.equal(await page.locator("#patch-window").count(), 0);
    const data: SiteUpgrade = {
      current: source,
      status: "ready",
      plan,
      receipt: null,
    };
    let posts = 0;
    await context.route(origin + "/api/v1" + path, async (route: any) => {
      const r = route.request();
      if (r.method() === "POST") {
        posts++;
        assert.deepEqual(r.postDataJSON(), plan);
        data.plan = null;
        data.status = "busy";
        data.receipt = {
          plan,
          id: crypto.randomUUID(),
          state: "running",
          step: "checking",
          database: "unchanged",
          updated_at: Date.now(),
          expires_at: Date.now() + 60000,
        };
      }
      await route.fulfill({ json: data });
    });
    await page.reload();
    const confirm = page.getByRole("button", {
      name: en ? "Confirm upgrade" : "确认升级",
    });
    await confirm.waitFor();
    await page
      .getByText(en ? /three health checks/ : /连续三次健康检查/)
      .waitFor();
    assert.match(
      await page.locator("header.topbar").innerText(),
      en ? /Versions and updates/ : /版本与更新/,
    );
    if (process.env.PALSPROXY_UI_AUDIT === "1")
      await page.screenshot({
        path: "work/step8/confirm-" + lang + ".png",
        fullPage: true,
      });
    await confirm.click();
    await page
      .getByText(en ? "Update in progress" : "升级处理中", { exact: true })
      .waitFor();
    await page.close();
    const reopened = await context.newPage();
    reopened.setDefaultTimeout(10000);
    await reopened.goto(origin + "/#/admin/updates");
    await reopened
      .getByText(en ? "Update in progress" : "升级处理中", { exact: true })
      .waitFor();
    const receipt = data.receipt!;
    receipt.step = "switching";
    receipt.state = "unknown";
    receipt.reason = "cutover";
    receipt.database = "unchanged";
    await reopened
      .getByRole("button", {
        name: en ? "Refresh status" : "刷新状态",
        exact: true,
      })
      .click();
    await reopened
      .getByRole("heading", { name: en ? /Outcome unconfirmed/ : /结果待核实/ })
      .waitFor();
    await reopened
      .getByText(en ? /Could not confirm the switch/ : /未确认版本切换结果/)
      .waitFor();
    assert.equal(
      await reopened
        .getByRole("button", { name: en ? "Confirm upgrade" : "确认升级" })
        .count(),
      0,
    );
    assert.ok(
      await reopened.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (process.env.PALSPROXY_UI_AUDIT === "1")
      await reopened.screenshot({
        path: "work/step8/unknown-" + lang + ".png",
        fullPage: true,
      });
    await reopened.getByText(en ? /After 90 seconds/ : /满 90 秒/).waitFor();
    receipt.state = "failed";
    await reopened
      .getByRole("button", {
        name: en ? "Refresh status" : "刷新状态",
        exact: true,
      })
      .click();
    await reopened
      .getByText(en ? /original version was verified/ : /已核实原版本仍在服务/)
      .waitFor();
    assert.equal(posts, 1);
    await context.close();
  }
});
