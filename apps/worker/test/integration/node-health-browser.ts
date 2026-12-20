import { seedHeartbeat } from "../fixtures/observation.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { sharedManagedSource } from "../fixtures/managed-record.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
test("node evidence exposes unverified layers, recovers failed reads and expires without pretending public health", async (t) => {
  const origin = "http://127.0.0.1:18893",
    f = await circleFixture(t, { runtime: true, origin }),
    id = await sharedManagedSource(f),
    node = (
      await (await f.request("/machines/" + id + "/nodes", "alice")).json()
    ).items[0];
  const boot = crypto.randomUUID();
  let sequence = 0;
  const report = async (core_state: "running" | "failed") => {
    const sampled_at = new Date().toISOString();
    await seedHeartbeat(
      f.db,
      id,
      {
        boot_id: boot,
        sequence: ++sequence,
        applied_revision: 1,
        sampled_at,
        core_state,
        agent_version: "test",
      },
      sampled_at,
    );
  };
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage(),
      path = `/#/machines/${id}/nodes/${node.node_id}`;
    await report("running");
    await page.goto(origin + path);
    const health = page.getByRole("region", {
      name: en ? "Health evidence" : "分层健康证据",
      exact: true,
    });
    const partial = en
      ? "Local operation reported; public proxy availability remains unverified."
      : "Agent 已上报运行状态，尚未验证公网连接。";
    await health.getByText(partial, { exact: true }).waitFor();
    assert.equal(
      await health
        .getByText(en ? "Not verified" : "未验证", { exact: true })
        .count(),
      4,
    );
    const capture = async (state: string) => {
      if (!process.env.PALSPROXY_SCREENSHOT_DIR) return;
      const path = resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR,
        `health-${lang}-${state}.png`,
      );
      if (en) await page.screenshot({ path, fullPage: true });
      else await health.screenshot({ path });
    };
    const badge = (label: string) =>
      health
        .locator('li [data-slot="badge"]')
        .filter({ hasText: label })
        .first();
    const api = origin + `/api/v1/machines/${id}/nodes/${node.node_id}/health`;
    await page.route(api, (route: any) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "internal_error", message: "Unavailable" },
        }),
      }),
    );
    await health
      .getByRole("button", { name: en ? "Refresh" : "刷新", exact: true })
      .click();
    await health.getByRole("alert").waitFor();
    assert.equal(await health.getByText(partial, { exact: true }).count(), 0);
    assert.equal(await health.locator("li").count(), 0);
    await page.unroute(api);
    await health
      .getByRole("button", { name: en ? "Refresh" : "刷新", exact: true })
      .click();
    await health.getByText(partial, { exact: true }).waitFor();
    await page.evaluate(() => {
      (document.activeElement as HTMLElement)?.blur();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `node-health-${lang}.png`,
        ),
        fullPage: true,
      });
    assert.equal(await badge(en ? "Reported" : "已上报").getAttribute("data-variant"), "success");
    assert.equal(await badge(en ? "Unknown" : "未知").getAttribute("data-variant"), "warning");
    assert.equal(await health.locator('li [data-slot="badge"] svg').count(), 8);
    await capture("partial");
    await health
      .getByRole("link", {
        name: en ? "DNS and certificates" : "域名与证书",
        exact: true,
      })
      .click();
    await page
      .getByRole("tab", {
        name: en ? "Connection & certificate" : "连接与证书",
        exact: true,
      })
      .waitFor();
    assert(page.url().endsWith("tab=connection"));
    await page.goto(origin + path);
    await health.getByText(partial, { exact: true }).waitFor();
    await report("failed");
    await health
      .getByRole("button", { name: en ? "Refresh" : "刷新", exact: true })
      .click();
    const failed = badge(en ? "Failed" : "失败");
    await failed.waitFor();
    assert.equal(await failed.getAttribute("data-variant"), "error");
    const actions = health.getByRole("link");
    assert.equal(await actions.first().getAttribute("data-variant"), "recovery");
    assert.equal(await actions.last().getAttribute("data-variant"), "outline");
    await capture("failed");
    await page.clock.setFixedTime(new Date(Date.now() + 120000));
    await health
      .getByText(
        en
          ? "Evidence expired. Refresh before using these observations."
          : "证据已过期，请刷新后再判断。",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      await health
        .getByText(en ? "Reported" : "已上报", { exact: true })
        .count(),
      0,
    );
    assert.equal(await failed.count(), 0);
    assert.equal(await badge(en ? "Expired" : "已过期").getAttribute("data-variant"), "warning");
    await capture("expired");
    await context.close();
  }
});
