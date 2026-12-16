import { activateWithKeyboard, assertAuditSurface, launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";

for (const lang of ["zh-CN", "en"])
  test("administrative audit browser " + lang, async (t) => {
    const origin = "http://127.0.0.1:18833";
    const f = await circleFixture(t, { runtime: true, origin });
    const taskId = crypto.randomUUID();
    await f.request("/invitations", "owner", "POST", {});
    await f.db
      .prepare(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,task_id,resource_revision) VALUES(?,?,?,?,?,?,?)",
      )
      .bind(
        crypto.randomUUID(),
        f.ids.alice,
        "source.sync_failed",
        crypto.randomUUID(),
        new Date().toISOString(),
        taskId,
        7,
      )
      .run();
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const context = await spaContext(browser, f, origin, lang, "owner");
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e: Error) => errors.push(e.message));
    await page.goto(origin + "/#/admin/audit?actor_id=" + f.ids.alice + "&result=failed");
    await activateWithKeyboard(page.getByRole("button", {
      name: lang === "en" ? "Clear filters" : "清除筛选", exact: true,
    }));
    await page.waitForURL(/#\/admin\/audit$/);
    await page
      .getByRole("heading", {
        name: lang === "en" ? "Audit log" : "操作审计",
        exact: true,
      })
      .waitFor();
    await page.locator(".event-row").getByText("alice", { exact: true }).waitFor();
    await page.getByRole("button", { name: "alice", exact: true }).waitFor({state:"hidden"});
    await activateWithKeyboard(
      page.getByRole("button", {
        name: lang === "en" ? "Filter by member" : "按成员筛选",
        exact: true,
      }),
    );
    const picker = page.getByRole("dialog");
    await picker.getByRole("textbox", {
      name: lang === "en" ? "Search nicknames" : "搜索昵称",
    }).fill("alice");
    await activateWithKeyboard(picker.getByRole("button", { name: /alice/ }));
    assert.equal(new URLSearchParams(page.url().split("?")[1]).get("actor_id"), f.ids.alice);
    await activateWithKeyboard(
      page.getByRole("button", {
        name: lang === "en" ? "Clear member filter" : "清除成员筛选",
        exact: true,
      }),
    );
    await activateWithKeyboard(
      page
        .getByRole("button", {
          name: lang === "en" ? "Filter by actor" : "只看此操作人",
          exact: true,
        })
        .first(),
    );
    assert.ok(page.url().includes("actor_id="));
    await page.reload();
    await page.getByRole("button", { name: "alice", exact: true }).waitFor();
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        "admin-audit-" + lang + ".png",
      ),
      fullPage: true,
    });
    await activateWithKeyboard(
      page
        .getByRole("button", {
          name: lang === "en" ? "View details" : "查看详情",
          exact: true,
        })
        .first(),
    );
    await page
      .getByRole("dialog")
      .getByText(lang === "en" ? "Not recorded" : "未记录", { exact: true })
      .first()
      .waitFor();
    await page.getByRole("dialog").getByText(taskId, { exact: true }).waitFor();
    await page.getByRole("dialog").getByText("7", { exact: true }).waitFor();
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        "admin-audit-detail-" + lang + ".png",
      ),
      fullPage: true,
    });
    await context.route("**/api/v1/admin/audit**", async (route: any) =>
      route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({
          request_id: crypto.randomUUID(),
          error: {
            code: "forbidden",
            message: "Access revoked",
            next_action: "request_access",
            retryable: false,
          },
        }),
      }),
    );
    await context.setOffline(true);
    await page.waitForFunction(() => !navigator.onLine);
    const denied = page.waitForResponse(
      (response: any) =>
        new URL(response.url()).pathname === "/api/v1/admin/audit" &&
        response.status() === 403,
    );
    await context.setOffline(false);
    await denied;
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.deepEqual(errors, []);
    await assertAuditSurface(page);
    await page.close();
    await context.unrouteAll({ behavior: "wait" });
    await context.close();
  });
