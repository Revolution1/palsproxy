import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("admin page hierarchy and responsive layout compared with approved demo", async (t) => {
  const demoURL = process.env.PALSPROXY_DEMO_URL;
  const output = process.env.PALSPROXY_SCREENSHOT_DIR;
  assert(demoURL && output);
  await mkdir(output, { recursive: true });
  const origin = "http://127.0.0.1:18926";
  const f = await circleFixture(t, { runtime: true, origin });
  for (const [path, input] of [
    ["/sources", { name: "旅行订阅", kind: "subscription_url", url: "https://example.invalid/subscription" }],
    ["/invitations", { email: "friend@example.invalid" }],
    ["/groups", { name: "旅行伙伴" }],
  ] as const) {
    const response = await f.request(path, "owner", "POST", input);
    assert.equal(response.status, 201);
  }
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const observations = [];
  const routes = [
    "",
    "users",
    "invitations",
    "site",
    "access",
    "notices",
    "resources",
    "limits",
    "operations",
    "audit",
  ];
  for (const mobile of [false, true]) {
    const viewport = mobile
      ? { width: 375, height: 844 }
      : { width: 1440, height: 1000 };
    for (const kind of ["demo", "live"]) {
      const context =
        kind === "demo"
          ? await browser.newContext({ viewport })
          : await spaContext(browser, f, origin, "zh-CN", "owner");
      const page = await context.newPage();
      await page.setViewportSize(viewport);
      const errors: string[] = [];
      page.on("pageerror", (error: Error) => errors.push(error.message));
      for (const route of routes) {
        await page.goto(
          (kind === "demo" ? demoURL : origin) +
            "/#/admin" +
            (route ? "/" + route : ""),
        );
        await page.locator("main h1, main h2").first().waitFor();
        await page.waitForLoadState("networkidle");
        const layout = await page.evaluate(() => ({
          width: innerWidth,
          contentWidth: document.documentElement.scrollWidth,
          headings: Array.from(document.querySelectorAll("h1,h2,h3")).map(
            (heading) => heading.textContent,
          ),
        }));
        observations.push({
          kind,
          mobile,
          route: route || "overview",
          ...layout,
        });
        if (kind === "live")
          assert(layout.contentWidth <= layout.width, `${route} overflows`);
        await page.screenshot({
          path: resolve(
            output,
            `admin-${route || "overview"}-${kind}-${mobile ? "mobile" : "desktop"}.png`,
          ),
          fullPage: true,
          animations: "disabled",
        });
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
  await writeFile(
    resolve(output, "admin-layout-observations.json"),
    JSON.stringify(observations, null, 2) + "\n",
  );
});
