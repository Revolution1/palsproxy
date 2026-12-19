import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { fixture } from "../fixtures/certificate-task.ts";
import { AgentConfigService } from "../../src/services/agent-configs.ts";
import { seedHeartbeat } from "../fixtures/observation.ts";
import { AgentUsageService } from "../../src/services/agent-usage.ts";

test("subscription traffic, owner privacy and whole subscription reset across named links", async (t) => {
  const origin = "http://127.0.0.1:18817";
  const { f, machine, token } = await fixture(t, true, {
    origin,
    ipMode: "local",
  });
  const agent = new AgentConfigService(f.env);
  const sync = async () => {
    const config = await agent.readForExchange("Bearer " + token);
    const now = new Date().toISOString();
    await seedHeartbeat(
      f.db,
      machine,
      {
        boot_id: crypto.randomUUID(),
        sequence: 1,
        applied_revision: config.revision,
        sampled_at: now,
        core_state: "running",
        agent_version: "local",
      },
      now,
    );
    return config.nodes[0];
  };
  await sync();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en";
    const name = "Private family " + language;
    const result = await f.request("/subscriptions", "bob", "POST", {
      name,
      target: "clash-meta",
      inputs: [
        { source_id: machine, required: true, selector: { mode: "all" } },
      ],
    });
    assert.equal(result.status, 201);
    const sub = await result.json();
    const path = "/subscriptions/" + sub.id;
    const links = await f.request(
      path + "/links",
      "bob",
      "POST",
      { label: "Laptop" },
      { "If-Match": '"1"', "Idempotency-Key": crypto.randomUUID() },
    );
    assert.equal(links.status, 201);
    const { link } = await links.json();
    const secret = async (suffix: string) =>
      (await (await f.request(path + suffix, "bob")).json()).url;
    const download = async (url: string) =>
      (await f.request(new URL(url).pathname.replace("/api/v1", ""), "unknown"))
        .status;
    const original = await secret("/link"),
      secondary = await secret("/links/" + link.id + "/secret");
    const node = await sync();
    assert.equal(await download(secondary), 200);
    const owners = node.access_owners!;
    const access_id = owners[f.ids.bob].at(-1)!;
    const upload_bytes = "1073741824",
      download_bytes = "2147483648";
    await new AgentUsageService(f.env).receive("Bearer " + token, {
      batch_id: crypto.randomUUID(),
      node_id: node.node_id,
      revision: node.revision,
      epoch: crypto.randomUUID(),
      sampled_at: new Date().toISOString(),
      members: Object.keys(owners).map((member_id) => ({
        member_id,
        upload_bytes: member_id === f.ids.bob ? upload_bytes : "0",
        download_bytes: member_id === f.ids.bob ? download_bytes : "0",
      })),
      accesses: owners[f.ids.bob].map((id) => ({
        access_id: id,
        member_id: f.ids.bob,
        upload_bytes: id === access_id ? upload_bytes : "0",
        download_bytes: id === access_id ? download_bytes : "0",
      })),
    });
    const {
      managed_usage: [usage],
    } = await (await f.request(path, "bob")).json();
    const context = await spaContext(browser, f, origin, language, "bob");
    const page = await context.newPage();
    page.setDefaultTimeout(9000);
    const screenshot = async (target: any, label: string) => {
      await target.waitForLoadState("networkidle");
      assert.ok(
        await target.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await target.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            label + "-" + language + ".png",
          ),
        });
    };
    await page.goto(origin + "/#/subscriptions/" + sub.id);
    const panel = page.getByRole("region", {
      name: en ? "Managed traffic to date" : "自建节点累计实传",
    });
    await panel.getByText("#" + usage.reference, { exact: true }).waitFor();
    await panel.scrollIntoViewIfNeeded();
    await screenshot(page, "access");
    const owner = await spaContext(browser, f, origin, language);
    const dashboard = await owner.newPage();
    dashboard.setDefaultTimeout(9000);
    await dashboard.goto(origin + "/#/machines/" + machine + "?tab=usage");
    const row = dashboard.getByText("#" + usage.reference, { exact: true });
    await row.waitFor();
    await row.scrollIntoViewIfNeeded();
    assert.equal(await dashboard.getByText(name, { exact: true }).count(), 0);
    await screenshot(dashboard, "machine");
    const label = en ? "Reset access credentials" : "重置访问凭证";
    await page
      .getByRole("button", {
        name: en ? "More actions" : "更多操作",
        exact: true,
      })
      .first()
      .click();
    await page.getByRole("menuitem", { name: label, exact: true }).click();
    const confirm = page.getByRole("alertdialog");
    await confirm.getByRole("button", { name: label, exact: true }).click();
    await confirm.waitFor({ state: "hidden" });
    await panel
      .getByText(en ? /Waiting for node sync/ : /等待节点同步/)
      .waitFor();
    for (const url of [original, secondary])
      assert.notEqual(await download(url), 200);
    const next = await sync();
    assert.ok(next.members.every((m) => m.member_id !== access_id));
    await page.reload();
    await panel.getByText(en ? "Synced" : "已同步", { exact: true }).waitFor();
    assert.equal(
      (await (await f.request(path, "bob")).json()).managed_usage[0].down,
      download_bytes,
    );
    assert.equal(
      await download(await secret("/links/" + link.id + "/secret")),
      200,
    );
    await context.close();
    await owner.close();
  }
});
