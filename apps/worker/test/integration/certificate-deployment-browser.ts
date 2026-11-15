import { seedHeartbeat } from "../fixtures/observation.ts";
import { AgentPresenceRepository } from "../../src/repositories/agent-presence.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { issued } from "../fixtures/issued-certificate.ts";
import { AgentIssuedCertificatesRepository } from "../../src/repositories/agent-issued-certificates.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
for (const lang of ["zh-CN", "en"])
  test(`certificate deployment user journey (${lang})`, async (t) => {
    const x = await issued(t, true),
      en = lang === "en",
      origin = x.env.APP_ORIGIN;
    assert(origin);
    await new AgentIssuedCertificatesRepository(x.env.DB).received(
      x.hash,
      x.machine,
      x.input.request_id,
      {
        request_id: x.input.request_id,
        csr_sha256: x.certificate.csr_sha256,
        fingerprint_sha256: x.certificate.fingerprint_sha256,
      },
    );
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const context = await spaContext(browser, x.f, origin, lang),
      page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error: Error) => errors.push(error.message));
    await page.goto(
      origin +
        `/#/machines/${x.machine}/nodes/${x.node.node_id}?tab=connection`,
    );
    const region = page.getByRole("region", {
      name: en ? "Domain and loaded certificate" : "域名与已加载证书",
      exact: true,
    });
    await region
      .getByText(en ? "Received and ready" : "已接收，可部署", { exact: true })
      .waitFor();
    await region
      .getByRole("button", {
        name: en ? "Deploy received certificate" : "部署已接收证书",
        exact: true,
      })
      .click();
    await region
      .getByText(en ? "Awaiting Agent loading" : "等待 Agent 加载", {
        exact: true,
      })
      .waitFor();
    assert.equal(
      await region
        .getByText(en ? "Currently loaded by Agent" : "Agent 当前已加载", {
          exact: true,
        })
        .count(),
      0,
    );
    await page.reload();
    await region
      .getByText(en ? "Awaiting Agent loading" : "等待 Agent 加载", {
        exact: true,
      })
      .waitFor();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.evaluate(() => {
      (document.activeElement as HTMLElement)?.blur();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `certificate-deployment-waiting-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });

    const current = await (
      await x.f.request(`/machines/${x.machine}`, "alice")
    ).json();
    const members = await x.f.db
      .prepare(
        "SELECT member_id FROM node_version_members WHERE node_id=? AND revision=?",
      )
      .bind(x.node.node_id, x.input.node_revision)
      .all<{ member_id: string }>();
    const now = Date.now(),
      sampled = new Date(now).toISOString(),
      boot = crypto.randomUUID();
    const heartbeat = {
      boot_id: boot,
      sequence: 1,
      applied_revision: current.desired_revision,
      sampled_at: sampled,
      agent_version: "browser-test",
      core_state: "running",
    };
    await seedHeartbeat(x.f.db,x.machine,JSON.stringify(heartbeat),sampled);
    await new AgentPresenceRepository(x.env.DB).receive(
      x.hash,
      {
        boot_id: boot,
        sequence: 1,
        applied_revision: current.desired_revision,
        sampled_at: sampled,
        coverage: "core_excludes_loopback",
        nodes: [
          {
            node_id: x.node.node_id,
            revision: x.input.node_revision,
            members: members.results.map((m) => ({ ...m, active_ips: 0 })),
            certificate: {
              fingerprint_sha256: x.certificate.fingerprint_sha256,
              issued_request: {
                request_id: x.input.request_id,
                csr_sha256: x.certificate.csr_sha256,
              },
              server_name: x.certificate.server_name,
              not_before: x.certificate.not_before,
              not_after: x.certificate.not_after,
              trust_store: "local",
              reload_state: "loaded",
            },
          },
        ],
      },
      now,
    );
    await region
      .getByRole("button", { name: en ? "Refresh" : "刷新", exact: true })
      .click();
    await region
      .getByText(en ? "Currently loaded by Agent" : "Agent 当前已加载", {
        exact: true,
      })
      .waitFor();
    await page.evaluate(() => {
      (document.activeElement as HTMLElement)?.blur();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    await page.waitForFunction(() => window.scrollY === 0);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `certificate-deployment-loaded-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    await page.clock.setFixedTime(new Date(now + 120000));
    await region
      .getByText(en ? "Awaiting a fresh report" : "等待最新上报", {
        exact: true,
      })
      .waitFor();
    assert.equal(
      await region
        .getByText(en ? "Currently loaded by Agent" : "Agent 当前已加载", {
          exact: true,
        })
        .count(),
      0,
    );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.deepEqual(errors, []);
    await context.close();
  });
