import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import type { Request as MiniflareRequest } from "miniflare";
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

test("owner click reaches the Worker and durable release gate for only the returned build", async (t) => {
  const origin = "http://127.0.0.1:18832";
  const hook =
    "https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/synthetic";
  const build = crypto.randomUUID(),
    version = "999.0.0-rc.1",
    deployment = "b".repeat(40);
  let calls = 0;
  let denied = true;
  const f = await circleFixture(t, {
    origin,
    backgroundRuntime: true,
    github: { GITHUB_CLIENT_ID: "synthetic", GITHUB_CLIENT_SECRET: "example" },
    bundledAgentVersion: "1.0.0",
    upstreamBuild: {
      PP_UPSTREAM_CHANNEL: "preview",
      PP_UPSTREAM_DEPLOY_HOOK: hook,
    },
    outboundService: async (req: MiniflareRequest) => {
      const url = new URL(req.url);
      const auth = req.headers.get("authorization");
      if (auth) {
        assert.equal(url.hostname, "api.github.com");
        assert.equal(auth, "Basic " + btoa("synthetic:example"));
        if (denied)
          return new Response(null, {
            status: 403,
            headers: { "x-ratelimit-remaining": "0", "retry-after": "2" },
          });
      }
      if (url.pathname.endsWith("/releases"))
        return Response.json([
          { tag_name: "v" + version, draft: false, prerelease: true },
        ]);
      if (url.pathname.endsWith("/commits"))
        return Response.json([{ sha: deployment }]);
      assert.equal(req.url, hook);
      assert.equal(req.method, "POST");
      calls++;
      return Response.json({ success: true, result: { build_uuid: build } });
    },
  });
  const path = "/admin/site-upgrade";
  const saved = await f.request(path + "/channel", "owner", "PUT", {
    mode: "manual",
    channel: "preview",
    approved: null,
    revision: null,
  });
  assert.equal(saved.status, 200);
  const { revision } = await saved.json();
  const input = { revision, version, deployment };
  assert.equal(
    (await f.request(path + "/upstream", "admin", "POST", input)).status,
    403,
  );
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await spaContext(browser, f, origin, "zh-CN", "owner");
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(origin + "/#/admin/updates");
  const upgrade = page.getByRole("button", { name: "立即升级至 v" + version });
  const response = page.waitForResponse((res: { url(): string }) =>
    res.url().endsWith(path + "/upstream"),
  );
  await upgrade.click();
  const limited = await response;
  assert.equal(limited.status(), 429);
  assert.equal(await limited.headerValue("retry-after"), "2");
  await page.getByText(/GitHub 已限制版本查询频率/).waitFor();
  assert.equal(calls, 0);
  denied = false;
  await upgrade.click();
  const running = page.getByText("正在等待 v" + version + " 上线");
  await running.waitFor();
  await page.reload();
  await running.waitFor();
  assert.equal(
    (await f.request(path + "/upstream", "owner", "POST", input)).status,
    409,
  );
  const gate = async (id: string) => {
    const res = await f.dispatch(
      origin + "/api/internal/release-allowed?version=" + version,
      {
        method: "GET",
        headers: { "PalsProxy-Build": id, "PalsProxy-Deployment": deployment },
      },
    );
    assert.equal(res.status, 200);
    return (await res.json()).allowed;
  };
  assert.equal(await gate(crypto.randomUUID()), false);
  assert.equal(await gate(build), true);
  await page.getByRole("button", { name: "撤销许可" }).click();
  await running.waitFor({ state: "hidden" });
  assert.equal(await gate(build), false);
  assert.equal(calls, 1);
  await context.close();
});
