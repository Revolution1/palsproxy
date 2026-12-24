import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  recommendationsURL,
  releasePolicySchema,
  type ReleasePolicy,
  type UpstreamBuild,
  type PatchPolicy,
} from "@palsproxy/contracts";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("browser setup, recovery file, SQL integrity, takeover and owner maintenance window", async (t) => {
  const origin = "http://127.0.0.1:18837";
  const f = await circleFixture(t, { runtime: true, origin });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const sql = readFileSync("apps/web/dist/install/palsproxy.sql");
  const sum = createHash("sha256").update(sql).digest("hex");
  const agent = { version: "1.0.0", commit: "a".repeat(40) };
  const target = {
    panel: { version: "1.0.1", commit: "b".repeat(40) },
    agent,
    from: { panel: { version: "1.0.0", commit: "c".repeat(40) }, agent },
    deployment_commit: "d".repeat(40),
    deployment_sha256: "e".repeat(64),
    verified_from: [],
  };
  const path = "/admin/site-upgrade/patches";
  for (const actor of ["alice", "admin"])
    assert.equal(
      (await f.request("/admin/site-upgrade/available", actor)).status,
      403,
    );
  for (const actor of ["alice", "admin"])
    assert.equal(
      (await f.request(path, actor, "PUT", { hour_utc: 3, revision: null }))
        .status,
      403,
    );
  assert.equal(
    (await f.request(path, "owner", "PUT", { hour_utc: 24, revision: null }))
      .status,
    400,
  );
  for (const actor of ["alice", "admin", "owner"]) {
    const res = await f.request("/admin/site-upgrade/channel", actor, "PUT", {
      channel: "preview",
      mode: "automatic",
      approved: null,
      revision: null,
    });
    assert.equal(res.status, actor === "owner" ? 409 : 403);
  }
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang, "owner");
    const page = await context.newPage();
    page.setDefaultTimeout(9000);
    async function snap(name: string) {
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        name,
      );
      if (process.env.PALSPROXY_UI_AUDIT === "1")
        await page.screenshot({
          path:
            (process.env.PALSPROXY_UI_DIR ?? "work/install-1224/") +
            name +
            "-" +
            lang +
            ".png",
          fullPage: true,
        });
    }
    let approved = false,
      db = "missing",
      intact = false;
    for (const url of ["/install", "/install/site"])
      await context.route(origin + url, (r: any) =>
        r.fulfill({
          contentType: "text/html",
          body: readFileSync("apps/web/dist/index.html"),
        }),
      );
    await context.route(recommendationsURL, async (route: any) => {
      const headers = await route.request().allHeaders();
      assert.ok(!headers.cookie && !headers.authorization && !headers.referer);
      await route.fulfill({
        json: {
          schema: 1,
          recommended: target.deployment_commit,
          deployments: [
            approved ? { ...target, browser_install_sha256: sum } : target,
          ],
        },
        headers: { "access-control-allow-origin": "*" },
      });
    });
    await context.route(origin + "/release.json", (r: any) =>
      r.fulfill({
        json: {
          ...target.panel,
          channel: "stable",
          dirty: false,
          agent_version: agent.version,
          agent_commit: agent.commit,
          deployment_sha256: target.deployment_sha256,
        },
      }),
    );
    await context.route(origin + "/downloads/agent/release.json", (r: any) =>
      r.fulfill({ json: { ...agent, channel: "stable" } }),
    );
    await context.route(origin + "/api/v1/capabilities", (r: any) =>
      r.fulfill({
        json: {
          release: target.panel.version,
          bundled_agent_version: agent.version,
        },
      }),
    );
    await context.route(origin + "/api/v1/system/status", (r: any) =>
      db === "missing"
        ? r.fulfill({ status: 503 })
        : r.fulfill({
            json: {
              initialized: db === "existing",
              setup_available: db === "ready",
              authentication: "available",
              site_name: null,
            },
          }),
    );
    await context.route(origin + "/install/palsproxy.sql", (r: any) =>
      r.fulfill({ body: intact ? sql : "altered" }),
    );
    await page.goto(origin + "/install");
    await page
      .getByText(
        en ? "Browser installation is not enabled" : "此版本尚未开放",
        { exact: false },
      )
      .waitFor();
    await page
      .getByRole("link", {
        name: en ? "Install without a Git repository" : "无仓库安装指南",
      })
      .waitFor();
    await snap("standalone");
    approved = true;
    const retry = page.getByRole("button", {
      name: en ? "Check again" : "重新检查",
    });
    await retry.click();
    await page.locator("#install-origin").fill("https://panel.example.org");
    await page
      .getByText("https://panel.example.org/api/v1/auth/github/callback")
      .waitFor();
    const downloaded = page.waitForEvent("download");
    await page
      .getByRole("button", {
        name: en ? "Generate and download keys" : "生成并下载密钥",
      })
      .click();
    const keys = JSON.parse(
      readFileSync(await (await downloaded).path(), "utf8"),
    );
    assert.ok(
      [keys.DATA_ENCRYPTION_KEY, keys.SETUP_SECRET].every((v) =>
        /^[0-9a-f]{64}$/.test(v),
      ) && keys.SETUP_SECRET !== keys.DATA_ENCRYPTION_KEY,
    );
    assert.ok(
      !(
        (await page.content()) +
        (await page.evaluate(() => JSON.stringify(localStorage)))
      ).includes(keys.DATA_ENCRYPTION_KEY),
    );
    await page.getByRole("checkbox").click();
    await page
      .getByRole("link", {
        name: en ? "Deploy to Cloudflare" : "打开 Cloudflare 部署",
      })
      .waitFor();
    await snap("launch");
    await page.goto(origin + "/install/site");
    await page.getByRole("checkbox").click();
    await page
      .getByText(en ? "Unable to verify" : "无法校验初始化", { exact: false })
      .waitFor();
    intact = true;
    await page
      .getByRole("button", { name: en ? "Verify SQL again" : "重新校验 SQL" })
      .click();
    const download = page.getByRole("button", {
      name: en ? "Download verified SQL" : "下载已校验的 SQL",
    });
    await download.waitFor();
    await snap("database");
    const ready = page.waitForEvent("download");
    await download.click();
    assert.ok(readFileSync(await (await ready).path()).equals(sql));
    db = "ready";
    await retry.click();
    await page
      .getByRole("link", { name: en ? "Bind first owner" : "绑定首位所有者" })
      .waitFor();
    db = "existing";
    await page.reload();
    const existing = page.getByRole("link", {
      name: en ? "Review existing site" : "检查已有站点",
    });
    await existing.waitFor();
    assert.equal(await page.getByRole("checkbox").count(), 0);
    let policy: PatchPolicy = { hour_utc: null, revision: null };
    await context.route(origin + "/api/v1/admin/site-upgrade", async (r: any) =>
      r.fulfill({
        json: {
          current: {
            panel: target.panel,
            agent,
            tool_commit: target.deployment_commit,
            deployment_sha256: target.deployment_sha256,
            worker_version: crypto.randomUUID(),
          },
          status: "current",
          receipt: null,
          plan: null,
          patch_policy: policy,
        },
      }),
    );
    await context.route(origin + "/api/v1" + path, async (r: any) => {
      assert.deepEqual(r.request().postDataJSON(), {
        hour_utc: 3,
        revision: null,
      });
      policy = { hour_utc: 3, revision: crypto.randomUUID() };
      await r.fulfill({ json: policy });
    });
    await existing.click();
    await page.locator("#patch-window").click();
    await page
      .getByRole("option", { name: "03:00 – 04:00 UTC", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: en ? "Save setting" : "保存设置",
        exact: true,
      })
      .click();
    await page.waitForFunction(() =>
      document.getElementById("patch-window")?.innerText.includes("03:00"),
    );
    await page.reload();
    await page
      .locator("#patch-window")
      .getByText("03:00 – 04:00 UTC")
      .waitFor();
    await page.getByText(en ? /Next check at/ : /下次检查时间为/).waitFor();
    await snap("window");
    assert.equal(policy.hour_utc, 3);
    const releasePath = origin + "/api/v1/admin/site-upgrade";
    let release: ReleasePolicy = {
      channel: "preview",
      mode: "automatic",
      approved: null,
      revision: null,
    };
    let build: UpstreamBuild | undefined;
    let deployment: string | null | undefined;
    let posts = 0;
    const state = () => ({
      status: "upstream",
      current: null,
      receipt: null,
      plan: null,
      upstream: {
        version: build?.state === "succeeded" ? "1.0.1" : "1.0.1-rc.2",
        agent: agent.version,
        policy: release,
        build,
      },
    });
    await context.route(releasePath, async (r: any) =>
      r.fulfill({ json: state() }),
    );
    await context.route(releasePath + "/upstream", async (r: any) => {
      assert.equal(r.request().method(), "POST");
      assert.deepEqual(r.request().postDataJSON(), {
        version: "1.0.1",
        revision: release.revision,
        deployment,
      });
      posts++;
      build = { version: "1.0.1", state: "running", started_at: Date.now() };
      release = { ...release, revision: crypto.randomUUID() };
      await r.fulfill({ json: state() });
    });
    await context.unroute(origin + "/api/v1/capabilities");
    let published = false;
    await context.route(releasePath + "/available", async (r: any) =>
      r.fulfill({
        json: {
          source: "upstream",
          current: state().upstream.version,
          deployment,
          channel: release.channel,
          version: published && build?.state !== "succeeded" ? "1.0.1" : null,
        },
      }),
    );
    const expected = [
      { channel: "stable", mode: "automatic", approved: null },
      { channel: "stable", mode: "manual", approved: null },
      { channel: "stable", mode: "manual", approved: "1.0.1" },
      { channel: "stable", mode: "manual", approved: null },
    ];
    await context.route(releasePath + "/channel", async (r: any) => {
      const input = releasePolicySchema.parse(r.request().postDataJSON());
      assert.deepEqual(input, {
        ...expected.shift(),
        revision: release.revision,
      });
      release = { ...input, revision: crypto.randomUUID() };
      await r.fulfill({ json: release });
    });
    await page.reload();
    await page.locator("#release-channel").click();
    await page
      .getByRole("option", {
        name: en ? "Stable only" : "仅正式版",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: en ? "Save setting" : "保存设置",
        exact: true,
      })
      .click();
    await page
      .getByText(en ? /This preview will stay/ : /正在使用预览版/)
      .waitFor();
    await page.reload();
    await page
      .getByText(en ? /This preview will stay/ : /正在使用预览版/)
      .waitFor();
    await snap("channel");
    await page.locator("#release-mode").click();
    await page
      .getByRole("option", {
        name: en ? "Manual approval" : "手动确认",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: en ? "Save setting" : "保存设置",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: en ? "Save setting" : "保存设置",
        exact: true,
      })
      .waitFor({ state: "hidden" });
    assert.equal(release.mode, "manual");
    published = true;
    await page.goto(origin + "/#/subscriptions");
    await page.reload();
    if (en) await page.getByRole("button", { name: "Open navigation" }).click();
    const badge = page.getByRole("link", {
      name: en ? "Update" : "有新版本",
      exact: true,
    });
    await badge.waitFor();
    await page
      .locator("main [data-slot=skeleton]")
      .first()
      .waitFor({ state: "hidden" });
    await snap("entry");
    await badge.click();
    const allow = page.getByRole("button", {
      name: en ? "Approve v1.0.1" : "允许升级至 v1.0.1",
      exact: true,
    });
    await allow.waitFor();
    assert.equal(await page.locator("#release-approval").count(), 0);
    await snap("manual");
    if (!en) {
      await page.setViewportSize({ width: 390, height: 844 });
      await snap("phone");
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
    await allow.click();
    const cancel = page.getByRole("button", {
      name: en ? "Revoke approval" : "撤销许可",
    });
    await cancel.waitFor();
    await page.reload();
    await cancel.waitFor();
    await snap("approved");
    await cancel.click();
    await allow.waitFor();
    assert.equal(expected.length, 0);
    await page.goto(origin + "/#/admin/site");
    await page
      .getByText(en ? "New version v1.0.1" : "发现新版本 v1.0.1")
      .waitFor();
    await snap("version");
    if (process.env.PALSPROXY_UI_AUDIT === "1") {
      await page
        .getByRole("region", { name: en ? "Version information" : "版本信息" })
        .screenshot({
          path:
            (process.env.PALSPROXY_UI_DIR ?? "work/install-1224/") +
            "card-" +
            lang +
            ".png",
        });
    }
    deployment = null;
    await page.goto(origin + "/#/admin/updates");
    await page.reload();
    await page
      .getByText(en ? /Published, but not yet/ : /生产分支还未就绪/)
      .waitFor();
    assert.equal(posts, 0);
    deployment = "e".repeat(40);
    await page
      .getByRole("button", { name: en ? "Refresh status" : "刷新状态" })
      .click();
    const now = page.getByRole("button", {
      name: en ? "Upgrade to v1.0.1 now" : "立即升级至 v1.0.1",
    });
    await now.waitFor();
    await snap("now");
    if (!en) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.reload();
      await now.waitFor();
      await snap("now-mobile");
    }
    await now.click();
    const running = page.getByText(
      en ? "Waiting for v1.0.1 to go live" : "正在等待 v1.0.1 上线",
    );
    await running.waitFor();
    await page.reload();
    await running.waitFor();
    assert.equal(await now.count(), 0);
    await snap("waiting");
    build = { version: "1.0.1", state: "succeeded", started_at: Date.now() };
    const reload = page.waitForEvent("load");
    await page
      .getByRole("button", { name: en ? "Refresh status" : "刷新状态" })
      .click();
    await reload;
    await page.getByText(en ? "v1.0.1 is live" : "v1.0.1 已上线").waitFor();
    assert.equal(posts, 1);
    await context.close();
  }
});
