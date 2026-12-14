import { sharedManagedSource } from "../fixtures/managed-record.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("refreshing server settings overlaps startup requests without showing setup or fetching inventory", async (t) => {
  const origin = "https://127.0.0.1:18888";
  const f = await circleFixture(t, { runtime: true, origin });
  const { id } = await (
    await f.request("/machines", "alice", "POST", { name: "Refresh test" })
  ).json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await spaContext(browser, f, origin, "zh-CN");
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(origin + "/#/machines/" + id + "?tab=settings");
  const name = page.locator("#machine-edit-name");
  await name.waitFor();
  const assets = await page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .map((entry) => new URL(entry.name).pathname)
      .filter((path) => path.startsWith("/assets/")),
  );
  assert(assets.some((path: string) => path.includes("/zh-CN-")));
  assert(!assets.some((path: string) => path.includes("/en-")));
  t.diagnostic("settings static assets: " + assets.length);
  const calls: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route("**/api/v1/**", async (route: any) => {
    const path = new URL(route.request().url()).pathname.slice(7);
    calls.push(path);
    if (path === "/auth/bootstrap") await gate;
    await route.fallback();
  });
  await Promise.all([
    page.waitForResponse("**/api/v1/machines/" + id),
    page.reload(),
  ]);
  await page.locator('.live-workspace[role="status"]').waitFor();
  assert.equal(await name.count(), 0);
  const before = calls.slice();
  const setup = await page.locator(".instance-header").count();
  if (process.env.PALSPROXY_SCREENSHOT_DIR)
    await page.screenshot({
      path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, "refresh.png"),
    });
  release();
  await name.waitFor();
  assert(before.includes("/machines/" + id));
  assert(
    !calls.some((path) =>
      ["/system/status", "/auth/session", "/auth/methods"].includes(path),
    ),
  );
  assert.equal(setup, 0);
  for (const path of ["/auth/bootstrap", "/machines/" + id]) {
    assert(before.includes(path));
    assert.equal(calls.filter((c) => c === path).length, 1);
  }
  assert(!calls.includes("/machines"));
  assert.equal(await name.inputValue(), "Refresh test");

  // A different account may have been active when the speculative request ran.
  // Its response must not seed the current member's React Query cache.
  let detailReads = 0;
  await page.route("**/api/v1/machines/" + id, async (route: any) => {
    detailReads++;
    if (route.request().headers()["x-workspace-preview"] === "1") {
      await route.fulfill({
        status: 200,
        headers: { "X-Workspace-Actor": "different-member" },
        json: {},
      });
    } else await route.fallback();
  });
  await page.reload();
  await name.waitFor();
  assert.equal(detailReads, 2);
  assert.equal(await name.inputValue(), "Refresh test");
  await context.close();
});

test("navigation reuses inventory and monitor, and skips hidden source lists", async (t) => {
  const origin = "https://127.0.0.1:18888";
  const f = await circleFixture(t, { runtime: true, origin });
  const id = await sharedManagedSource(f);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await spaContext(browser, f, origin, "en"),
    page = await context.newPage();
  page.setDefaultTimeout(10000);
  const calls: string[] = [];
  page.on("request", (req: any) => {
    const path = new URL(req.url()).pathname;
    if (path.startsWith("/api/v1/")) calls.push(path.slice(7));
  });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(origin + "/#/sources/" + id);
  await page
    .getByRole("heading", { name: "Travel server", exact: true })
    .first()
    .waitFor();
  assert(!calls.includes("/sources"));
  const machines = page.locator('nav a[href="#/machines"]').first();
  await machines.hover();
  await machines.focus();
  assert(!calls.includes("/machines"));
  await machines.click();
  const monitor = page.getByRole("region", {
    name: "Monitor a server",
    exact: true,
  });
  await monitor
    .getByRole("heading", { name: "Travel server", exact: true })
    .waitFor();
  assert(!calls.includes("/machines/" + id));
  await page.goto(origin + "/#/machines/" + id + "?tab=settings");
  await page.locator("#machine-edit-name").waitFor();
  await page.goBack();
  await monitor
    .getByRole("heading", { name: "Travel server", exact: true })
    .waitFor();
  assert.equal(calls.filter((path) => path === "/machines").length, 1);
  assert.equal(calls.filter((path) => path === "/machines/" + id).length, 1);
  await context.close();
});
