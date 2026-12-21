import {activateWithKeyboard,assertAuditSurface} from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { sharedManagedSource } from "../fixtures/managed-record.ts";
import { digest } from "../../src/services/setup.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
test("node detail preserves identity across edit, scoped tabs and archive", async (t) => {
  const origin = "http://127.0.0.1:18889",
    f = await circleFixture(t, { runtime: true, origin });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      id = await sharedManagedSource(f);
    const snapshot = await (
        await f.request(`/machines/${id}/nodes`, "alice")
      ).json(),
      node = snapshot.items[0];
    const other = await f.request(
      `/machines/${id}/nodes`,
      "alice",
      "POST",
      { name: "Other node", settings: { ...node.settings, port: 9443 } },
      { "If-Match": `"${snapshot.machine_revision}"` },
    );
    assert.equal(other.status, 201);
    const context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    await page.goto(origin + `/#/machines/${id}?tab=nodes`);
    await activateWithKeyboard(page
      .getByRole("link", { name: en ? "View endpoint" : "查看入口", exact: true })
      .first());
    // Select the authoritative node ID; list order is not an identity contract.
    await page.goto(origin + `/#/machines/${id}/nodes/${node.node_id}`);
    await page.getByRole("heading", { name: node.name, exact: true }).waitFor();
    const trail = page.getByRole("navigation", { name: en ? "Breadcrumb" : "面包屑导航" });
    assert.equal(await trail.locator('[aria-current="page"]').innerText(), node.name);
    assert.equal(await trail.getByRole("link", {name: "Travel server", exact: true}).getAttribute("href"), "#/machines/" + id + "?tab=nodes");
    assert.ok((await page.title()).startsWith(node.name + " · Travel server · "));
    const inspect = page.getByRole("link", { name: en ? /Inspect issues for/ : /查看 .* 的问题/ });
    assert.equal(await inspect.getAttribute("href"), "#/machines/" + id + "?tab=overview&setup=1");
    await activateWithKeyboard(inspect);
    await page.getByRole("heading", { name: en ? "Prepare the Agent" : "准备 Agent", exact: true }).waitFor();
    const labels = en
      ? ["Overview", "Usage", "Connection & certificate", "Events"]
      : ["运行概览", "使用情况", "连接与证书", "事件"];
    for (const [i, tab] of [
      "overview",
      "usage",
      "connection",
      "events",
    ].entries()) {
      await page.goto(
        origin + `/#/machines/${id}/nodes/${node.node_id}?tab=${tab}`,
      );
      await page.reload();
      const active = page.getByRole("tab", { name: labels[i], exact: true });
      await active.waitFor();
      assert.equal(await active.getAttribute("data-state"), "active");
      assert.equal(
        await page.getByText("Other node", { exact: true }).count(),
        0,
      );
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        true,
      );
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `node-detail-${tab}-${lang}.png`,
          ),
          fullPage: true,
          animations: "disabled",
        });
    }
    await page.goto(origin + `/#/machines/${id}/nodes/${node.node_id}`);
    await activateWithKeyboard(page
      .getByRole("button", {
        name: en ? "Pause endpoint" : "暂停入口",
        exact: true,
      }));
    await activateWithKeyboard(page
      .getByRole("dialog")
      .getByRole("button", {
        name: en ? "Pause endpoint" : "暂停入口",
        exact: true,
      }));
    await page
      .getByText(
        en
          ? "Pause requested; Agent stop unconfirmed"
          : "已请求暂停，等待 Agent 确认停止",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      (
        await (await f.request(`/machines/${id}/nodes`, "alice")).json()
      ).items.find((n: any) => n.node_id === node.node_id).paused,
      true,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `node-paused-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    const token = "pm_" + (en ? "8" : "9").repeat(64);
    await f.db
      .prepare(
        "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
      )
      .bind(crypto.randomUUID(), id, await digest(token))
      .run();
    const pausedSnapshot = await (
      await f.request(`/machines/${id}/nodes`, "alice")
    ).json();
    assert.equal(
      (
        await f.request(
          "/agent/heartbeat",
          "unknown",
          "POST",
          {
            boot_id: crypto.randomUUID(),
            sequence: 1,
            sampled_at: new Date().toISOString(),
            agent_version: "test",
            core_state: "running",
            applied_revision: pausedSnapshot.desired_revision,
          },
          { Authorization: "Bearer " + token },
        )
      ).status,
      200,
    );
    await page
      .getByText(en ? "Pause acknowledged by Agent" : "Agent 已确认暂停", {
        exact: true,
      })
      .waitFor();
    await activateWithKeyboard(page
      .getByRole("button", {
        name: en ? "Resume endpoint" : "恢复入口",
        exact: true,
      }));
    await activateWithKeyboard(page
      .getByRole("dialog")
      .getByRole("button", {
        name: en ? "Resume endpoint" : "恢复入口",
        exact: true,
      }));
    await page
      .getByRole("button", {
        name: en ? "Pause endpoint" : "暂停入口",
        exact: true,
      })
      .waitFor();
    const maintenanceKey = await f.createKey("alice");
    for(const paused of [true, false]) {
      const current = await (await f.request("/machines/" + id + "/nodes", maintenanceKey.token)).json();
      const selected = current.items.find((item: {node_id: string}) => item.node_id === node.node_id);
      const changed = await f.request("/machines/" + id + "/nodes/" + node.node_id + "/state", maintenanceKey.token, "PUT", {paused, node_revision: selected.revision}, {"If-Match": JSON.stringify(String(current.machine_revision))});
      assert.equal(changed.status, 200);
      await page.reload();
      await page.getByRole("button", {name: paused ? (en ? "Resume endpoint" : "恢复入口") : (en ? "Pause endpoint" : "暂停入口"), exact: true}).waitFor();
      const keyNode = await (await f.request("/machines/" + id + "/nodes/" + node.node_id, maintenanceKey.token)).json();
      assert.deepEqual(keyNode, await (await f.request("/machines/" + id + "/nodes/" + node.node_id, "alice")).json());
    }
    const nodesPath = `**/api/v1/machines/${id}/nodes/${node.node_id}`;
    await page.route(nodesPath, (route: any) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "internal_error",
            message: "Unavailable",
            retryable: true,
          },
        }),
      }),
    );
    await activateWithKeyboard(page
      .getByRole("button", { name: en ? "Refresh" : "刷新", exact: true })
      .first());
    await page.getByRole("alert").first().waitFor();
    assert.equal(
      await page
        .getByRole("button", {
          name: en ? "Edit endpoint" : "编辑入口",
          exact: true,
        })
        .count(),
      0,
    );
    await page.unroute(nodesPath);
    await page.reload();
    const nodePath = `/machines/${id}/nodes/${node.node_id}`;
    const beforeRename = await (await f.request(nodePath, "alice")).json();
    await activateWithKeyboard(page
      .getByRole("button", { name: en ? "Edit endpoint" : "编辑入口", exact: true }));
    const dialog = page.getByRole("dialog");
    await dialog
      .getByLabel(en ? "Endpoint name" : "入口名称", { exact: true })
      .fill("Renamed node");
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await dialog.screenshot({
        path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `node-rename-${lang}.png`),
        animations: "disabled",
      });
    await activateWithKeyboard(dialog
      .getByRole("button", { name: en ? "Save" : "保存", exact: true }));
    await page
      .getByRole("heading", { name: "Renamed node", exact: true })
      .waitFor();
    await page.waitForURL((url: URL) => url.hash.includes(node.node_id));
    const afterRename = await (await f.request(nodePath, "alice")).json();
    assert.equal(afterRename.node.name, "Renamed node");
    assert.equal(afterRename.node.revision, beforeRename.node.revision);
    assert.equal(afterRename.desired_revision, beforeRename.desired_revision);
    await activateWithKeyboard(page
      .getByRole("button", {
        name: en ? "Archive endpoint" : "归档入口",
        exact: true,
      }));
    await activateWithKeyboard(page
      .getByRole("dialog")
      .getByRole("button", {
        name: en ? "Archive endpoint" : "归档入口",
        exact: true,
      }));
    await page
      .getByText(
        en
          ? "Archived endpoints retain settings and usage history. The remote listener stops after the Agent syncs."
          : "归档后保留历史配置和用量。远端停止时间取决于 Agent 同步进度。",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      await page
        .getByRole("button", {
          name: en ? "Edit endpoint" : "编辑入口",
          exact: true,
        })
        .count(),
      0,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          "node-archived-" + lang + ".png",
        ),
        fullPage: true,
      });
    await page.goto(
      origin + "/#/machines/" + id + "?tab=nodes&node_status=archived",
    );
    await page.reload();
    await page.getByText("Renamed node", { exact: true }).waitFor();
    const inventory = page
      .locator("section")
      .filter({
        has: page.getByRole("combobox", {
          name: en ? "Endpoint status" : "入口状态",
          exact: true,
        }),
      })
      .last();
    assert.equal(
      await inventory.getByText("Other node", { exact: true }).count(),
      0,
    );
    assert.equal(
      await page
        .getByRole("button", {
          name: en ? "Edit endpoint" : "编辑入口",
          exact: true,
        })
        .count(),
      0,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          "node-archived-list-" + lang + ".png",
        ),
        fullPage: true,
      });
    await activateWithKeyboard(page
      .getByRole("link", { name: en ? "View endpoint" : "查看入口", exact: true }));
    await page.waitForURL((url: URL) => url.hash.includes(node.node_id));
    const backToArchived = page.getByRole("link", {
      name: en ? "Back to endpoints" : "返回代理入口", exact: true,
    }).and(page.locator('a[href*="tab=nodes"][href*="node_status=archived"]'));
    await activateWithKeyboard(backToArchived);
    await page.waitForURL((url: URL) => url.hash.includes("node_status=archived"));
    await assertAuditSurface(page);await context.close();
    if (
      process.env.PALSPROXY_DEMO_URL &&
      process.env.PALSPROXY_SCREENSHOT_DIR
    ) {
      const demo = await browser.newContext({
          viewport: en
            ? { width: 390, height: 844 }
            : { width: 1440, height: 1000 },
        }),
        demoPage = await demo.newPage();
      await demoPage.goto(
        process.env.PALSPROXY_DEMO_URL + "/#/machines/tokyo/nodes/tokyo-daily",
      );
      await demoPage
        .getByRole("heading", { name: "东京日常", exact: true })
        .waitFor();
      await demoPage.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `node-detail-demo-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
      await demo.close();
    }
  }
});
