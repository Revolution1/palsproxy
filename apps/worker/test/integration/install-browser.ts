import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { recommendationsURL, type PatchPolicy } from "@palsproxy/contracts";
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
    let release = {
      channel: "preview",
      mode: "automatic",
      approved: null,
      revision: null as string | null,
    };
    await context.route(releasePath, async (r: any) =>
      r.fulfill({
        json: {
          status: "upstream",
          current: null,
          receipt: null,
          plan: null,
          upstream: {
            version: "1.0.1-rc.2",
            agent: agent.version,
            policy: release,
          },
        },
      }),
    );
    await context.route(releasePath + "/channel", async (r: any) => {
      const input = r.request().postDataJSON();
      assert.deepEqual(input, { ...release, channel: "stable" });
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
    await page.locator("#release-approval").fill("1.0.1-rc.3");
    assert.ok(
      await page.locator("#release-approval[aria-invalid=true]").count(),
    );
    await page.locator("#release-approval").fill("1.0.1");
    await snap("manual");
    await context.close();
  }
});
