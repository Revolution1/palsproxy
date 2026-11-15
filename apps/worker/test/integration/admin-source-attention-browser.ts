import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("admin current issues drill into exact resources and clear inaccessible cached controls", async (t) => {
  const origin = "http://127.0.0.1:18895",
    f = await circleFixture(t, { runtime: true, origin });
  let selected: any;
  for (let index = 0; index < 6; index++) {
    const response = await f.request("/sources", "alice", "POST", {
      name: "Overview source " + index,
      kind: "subscription_url",
      url: "https://private.invalid/sub?token=SECRET_" + index,
    });
    assert.equal(response.status, 201);
    const source = await response.json();
    if (!index) selected = source;
  }
  assert.equal(
    (
      await f.request(
        "/admin/resources/" + selected.id + "/governance",
        "owner",
        "POST",
        { action: "quarantine", reason: "Check source quality" },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  await f.db
    .prepare(
      "UPDATE source_sync_jobs SET state='failed',finished_at=unixepoch(),error_code='source_fetch_failed' WHERE id=?",
    )
    .bind(selected.remote.sync.id)
    .run();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en",
      context = await spaContext(browser, f, origin, language, "owner"),
      page = await context.newPage();
    let writes = 0;
    page.on("request", (request: any) => {
      if (
        new URL(request.url()).pathname.startsWith("/api/v1/") &&
        !["GET", "HEAD"].includes(request.method())
      )
        writes++;
    });
    try {
      await page.goto(origin + "/#/admin");
      const summary = page.getByRole("region", {
        name: en ? "Sources needing attention" : "需要关注的来源",
        exact: true,
      });
      await summary.getByText(selected.name, { exact: true }).waitFor();
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `admin-source-attention-${language}.png`,
          ),
          fullPage: true,
          animations: "disabled",
        });
      await summary
        .getByRole("link", {
          name: en ? "View resource" : "查看资源",
          exact: true,
        })
        .first()
        .click();
      await page.waitForURL("**/admin/resources?source_id=" + selected.id);
      await page
        .getByText(selected.name, { exact: true }).filter({ visible: true })
        .waitFor();
      await page.reload();
      await page
        .getByText(selected.name, { exact: true }).filter({ visible: true })
        .waitFor();
      await page
        .getByRole("button", {
          name: en ? "Show all resources" : "查看全部资源",
          exact: true,
        })
        .click();
      assert(!page.url().includes("source_id="));
      await page.goto(origin + "/#/admin");
      await summary
        .getByRole("link", {
          name: en ? "View all 6 sources" : "查看全部 6 个来源",
          exact: true,
        })
        .click();
      await page.waitForURL("**/admin/resources?attention=any");
      const filter = page.getByRole("combobox", {
        name: en ? "Issue filter" : "问题筛选",
        exact: true,
      });
      await filter.click();
      await page
        .getByRole("option", {
          name: en ? "Quarantined" : "已隔离",
          exact: true,
        })
        .click();
      await page.waitForURL("**attention=quarantined");
      await page
        .getByText(selected.name, { exact: true }).filter({ visible: true })
        .waitFor();
      assert(!(await page.content()).includes("SECRET_"));
      await page
        .getByRole("button", {
          name: en ? "Release quarantine" : "解除隔离",
          exact: true,
        })
        .filter({ visible: true })
        .click();
      const modal = page.getByRole("dialog");
      await modal.waitFor();
      let denied = true;
      await page.route(origin + "/api/v1/admin/resources?**", (route: any) =>
        denied
          ? route.fulfill({
              status: 403,
              contentType: "application/json",
              body: JSON.stringify({
                request_id: crypto.randomUUID(),
                error: {
                  code: "forbidden",
                  message: "Denied",
                  retryable: false,
                  next_action: "request_access",
                },
              }),
            })
          : route.fallback(),
      );
      await context.setOffline(true);
      await page.waitForFunction(() => !navigator.onLine);
      const failed = page.waitForResponse(
        (response: any) =>
          new URL(response.url()).pathname === "/api/v1/admin/resources" &&
          response.status() === 403,
      );
      await context.setOffline(false);
      await failed;
      await modal.waitFor({ state: "hidden" });
      assert.equal(
        await page.getByText(selected.name, { exact: true }).count(),
        0,
      );
      denied = false;
      await page
        .getByRole("button", {
          name: en ? "Check again" : "重新检查",
          exact: true,
        })
        .click();
      await page
        .getByText(selected.name, { exact: true }).filter({ visible: true })
        .waitFor();
      assert.equal(await modal.count(), 0);
      await page.goto(origin + "/#/admin");
      await summary.waitFor();
      await page.route(origin + "/api/v1/admin/overview", (route: any) =>
        route.fulfill({
          status: 403,
          contentType: "application/json",
          body: JSON.stringify({
            request_id: crypto.randomUUID(),
            error: {
              code: "forbidden",
              message: "Denied",
              retryable: false,
              next_action: "request_access",
            },
          }),
        }),
      );
      await page
        .getByRole("button", { name: en ? "Refresh counts" : "刷新统计", exact: true })
        .click();
      await page.getByRole("alert").waitFor();
      assert.equal(await summary.count(), 0);
      assert.equal(
        await page.getByText(selected.name, { exact: true }).count(),
        0,
      );
      assert.equal(writes, 0);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
    } finally {
      await page.close();
      await context.unrouteAll({ behavior: "wait" });
      await context.close();
    }
  }
});
