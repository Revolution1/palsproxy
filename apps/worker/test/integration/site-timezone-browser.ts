import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
test("site timezone consistently changes recipe and account dates across a day boundary", async (t) => {
  const origin = "http://127.0.0.1:18847",
    f = await circleFixture(t, { runtime: true, origin });
  const source = await readFile(
    new URL(
      "../../../../packages/subscriptions/examples/template.json",
      import.meta.url,
    ),
    "utf8",
  );
  const response = await f.request("/recipes", "owner", "POST", {
    name: "Timezone reference",
    bundle: {
      sdk_version: "1",
      target: "clash-meta",
      payload: { kind: "template", format: "json", source },
    },
  });
  assert.equal(response.status, 201);
  const recipe = await response.json(),
    instant = "2026-11-06T00:30:00.000Z";
  await f.db.batch([
    f.db
      .prepare("UPDATE recipes SET created_at=? WHERE id=?")
      .bind(instant, recipe.id),
    f.db
      .prepare("UPDATE members SET created_at=? WHERE id=?")
      .bind(instant, f.ids.alice),
  ]);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await spaContext(browser, f, origin, "en", "owner"),
    page = await context.newPage();
  await page.goto(origin + "/#/recipes");
  await page.getByText(/Nov 6, 2026/).waitFor();
  await page.goto(origin + "/#/admin/site");
  await page.locator("#site-timezone").fill("America/Los_Angeles");
  const saved = page.waitForResponse(
    (r: any) =>
      r.url().endsWith("/api/v1/admin/site") &&
      r.request().method() === "PATCH",
  );
  await page.getByRole("button", { name: "Save", exact: true }).click();
  assert.equal((await saved).status(), 200);
  await page.goto(origin + "/#/recipes");
  await page.getByText(/Nov 5, 2026/).waitFor();
  assert.equal(await page.getByText(/Nov 6, 2026/).count(), 0);
  await page.screenshot({
    path: resolve(
      process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
      "site-timezone-recipes.png",
    ),
    fullPage: true,
  });
  await page.goto(origin + "/#/admin/users?q=alice");
  await page
    .getByRole("row")
    .filter({ hasText: "alice@example.invalid" })
    .getByText(/Nov 5, 2026/)
    .waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.lang), "en");
  await page.reload();
  await page
    .getByRole("row")
    .filter({ hasText: "alice@example.invalid" })
    .getByText(/Nov 5, 2026/)
    .waitFor();
  await context.close();
});
