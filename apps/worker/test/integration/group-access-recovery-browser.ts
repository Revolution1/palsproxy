import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("group management retains temporary-failure drafts and clears them on access denial", async (t) => {
  const origin = "http://127.0.0.1:18936",
    f = await circleFixture(t, { runtime: true, origin });
  assert.equal(
    (await f.request("/groups", "owner", "POST", { name: "Recovery group" }))
      .status,
    201,
  );
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang, "owner"),
      page = await context.newPage();
    let status = 200;
    await page.route("**/api/v1/groups*", async (route: any) => {
      if (status === 200 || route.request().method() !== "GET")
        return route.fallback();
      return route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify({
          request_id: crypto.randomUUID(),
          error: {
            code: status === 403 ? "forbidden" : "internal_error",
            message: "Unavailable",
            retryable: status !== 403,
            next_action: status === 403 ? "request_access" : "retry",
          },
        }),
      });
    });
    const writes: string[] = [];
    page.on("request", (r: any) => {
      if (r.url().includes("/api/v1/") && !["GET", "HEAD"].includes(r.method()))
        writes.push(r.url());
    });
    const refresh = async (next: number) => {
      await context.setOffline(true);
      await page.waitForFunction(() => !navigator.onLine);
      status = next;
      const response = page.waitForResponse(
        (r: any) =>
          new URL(r.url()).pathname === "/api/v1/groups" && r.status() === next,
      );
      await context.setOffline(false);
      await response;
      await page
        .locator('[role="alert"]')
        .first()
        .waitFor({ state: "attached" });
    };
    await page.goto(origin + "/#/circle?tab=groups");
    await page
      .getByRole("button", { name: en ? "Edit" : "编辑", exact: true })
      .click();
    const field = page.getByLabel(en ? "Group name" : "分组名称", {
      exact: true,
    });
    await field.fill("Unsaved group");
    await refresh(503);
    assert.equal(await field.inputValue(), "Unsaved group");
    await refresh(403);
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.equal(await field.count(), 0);
    assert.equal(
      await page
        .getByRole("button", {
          name: en ? "Create group" : "创建分组",
          exact: true,
        })
        .count(),
      0,
    );
    status = 200;
    await page
      .getByRole("button", {
        name: en ? "Check again" : "重新检查",
        exact: true,
      })
      .first()
      .click();
    await page
      .getByRole("heading", { name: "Recovery group", exact: true })
      .waitFor();
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.deepEqual(writes, []);
    await context.close();
  }
});
