import { seedHeartbeat } from "../fixtures/observation.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { sharedManagedSource } from "../fixtures/managed-record.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
for (const lang of ["zh-CN", "en"])
  test(`retained certificate warning and recovery (${lang})`, async (t) => {
    const origin = "http://127.0.0.1:18903",
      f = await circleFixture(t, { runtime: true, origin }),
      machine = await sharedManagedSource(f);
    const list = await (
        await f.request(`/machines/${machine}/nodes`, "alice")
      ).json(),
      node = list.items[0];
    const now = new Date().toISOString(),
      boot = crypto.randomUUID();
    const heartbeat = {
      boot_id: boot,
      sequence: 1,
      applied_revision: list.desired_revision,
      sampled_at: now,
      core_state: "running",
      agent_version: "test",
    };
    const snapshot = {
      boot_id: boot,
      sequence: 1,
      applied_revision: list.desired_revision,
      sampled_at: now,
      coverage: "core_excludes_loopback",
      nodes: [
        {
          node_id: node.node_id,
          revision: node.revision,
          members: [],
          certificate: {
            fingerprint_sha256: "a".repeat(64),
            server_name: "example.invalid",
            not_before: new Date(Date.now() - 3600000).toISOString(),
            not_after: new Date(Date.now() + 30 * 86400000).toISOString(),
            trust_store: "local",
            reload_state: "retained_previous",
          },
        },
      ],
    };
    await seedHeartbeat(f.db, machine, heartbeat, now, snapshot);
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const context = await spaContext(browser, f, origin, lang),
      page = await context.newPage(),
      en = lang === "en";
    const base = `/#/machines/${machine}/nodes/${node.node_id}`;
    await page.goto(origin + base);
    const health = page.getByRole("region", {
      name: en ? "Health evidence" : "分层健康证据",
      exact: true,
    });
    await health
      .getByText(
        en
          ? "Reported issues need attention. Review the layers below."
          : "存在上报的问题，请检查下方对应层。",
        { exact: true },
      )
      .waitFor();
    const warningBadge = health.getByText(en ? "Needs attention" : "需要关注", {
      exact: true,
    });
    assert.match(await warningBadge.getAttribute("class"), /text-warning/);
    if (!en && process.env.PALSPROXY_SCREENSHOT_DIR)
      await health.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          "health-zh-CN-warning.png",
        ),
        animations: "disabled",
      });
    await page.goto(origin + base + "?tab=connection");
    const region = page.getByRole("region", {
      name: en ? "Domain and loaded certificate" : "域名与已加载证书",
      exact: true,
    });
    const warning = region.getByRole("alert");
    await warning.waitFor();
    const dns = page.getByRole("region", {
      name: en ? "Domain resolution" : "域名解析",
      exact: true,
    });
    const settings = page.getByRole("region", {
      name: en ? "Connection settings" : "连接设置",
      exact: true,
    });
    assert((await region.boundingBox()).y < (await dns.boundingBox()).y);
    if (!en)
      assert((await region.boundingBox()).x > (await settings.boundingBox()).x);
    await page
      .getByRole("region", {
        name: en ? "Latest DNS preview" : "最近一次 DNS 预览",
        exact: true,
      })
      .waitFor({ state: "hidden" });
    await page
      .getByRole("region", {
        name: en ? "DNS operation status" : "DNS 执行状态",
        exact: true,
      })
      .waitFor({ state: "hidden" });
    await page
      .getByRole("region", {
        name: en ? "DNS binding records" : "DNS 绑定记录",
        exact: true,
      })
      .waitFor({ state: "hidden" });
    assert(
      (await warning.innerText()).includes(
        en ? "new certificate has not been deployed" : "新证书已部署",
      ),
    );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await region.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `certificate-retained-${lang}.png`,
        ),
        animations: "disabled",
      });
    await page.evaluate(() => {
      (document.activeElement as HTMLElement)?.blur();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `certificate-retained-page-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    await page.reload();
    await warning.waitFor();
    snapshot.nodes[0].certificate.reload_state = "loaded";
    snapshot.nodes[0].certificate.fingerprint_sha256 = "b".repeat(64);
    const sampled_at = new Date().toISOString();
    await seedHeartbeat(
      f.db,
      machine,
      { ...heartbeat, sequence: 2, sampled_at },
      sampled_at,
      { ...snapshot, sequence: 2, sampled_at },
    );
    await region
      .getByRole("button", { name: en ? "Refresh" : "刷新", exact: true })
      .click();
    await warning.waitFor({ state: "hidden" });
    await region.getByText("b".repeat(64), { exact: true }).waitFor();
    await page.clock.setFixedTime(new Date(Date.now() + 120000));
    await region
      .getByText(en ? "Report expired" : "上报已过期", { exact: true })
      .waitFor();
    await context.close();
  });
