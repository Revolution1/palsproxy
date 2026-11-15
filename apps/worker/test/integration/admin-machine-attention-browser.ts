import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
for (const lang of ["zh-CN", "en"])
  test("admin server attention ownership navigation " + lang, async (t) => {
    const origin = "http://127.0.0.1:18847",
      f = await circleFixture(t, { runtime: true, origin });
    for (const who of ["owner", "alice"])
      await f.db
        .prepare(
          "INSERT INTO machines(id,owner_id,name,created_at) VALUES(?,?,?,?)",
        )
        .bind(
          crypto.randomUUID(),
          f.ids[who],
          who + " server",
          new Date().toISOString(),
        )
        .run();
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const context = await spaContext(browser, f, origin, lang, "owner"),
      page = await context.newPage();
    let writes = 0;
    page.on("request", (r: any) => {
      if (r.url().includes("/api/") && r.method() !== "GET") writes++;
    });
    await page.goto(origin + "/#/admin");
    const summary = page.getByRole("region", {
      name: lang === "en" ? "Servers needing attention" : "需要关注的服务器",
      exact: true,
    });
    await summary.getByText("alice server", { exact: true }).waitFor();
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        "admin-machine-attention-" + lang + ".png",
      ),
      fullPage: true,
    });
    await summary
      .getByRole("button", {
        name: lang === "en" ? "View owner" : "查看所有者",
        exact: true,
      })
      .click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await summary
      .getByRole("button", {
        name: lang === "en" ? "View owner" : "查看所有者",
        exact: true,
      })
      .and(page.locator(":focus"))
      .waitFor();
    await summary
      .getByRole("link", {
        name: lang === "en" ? "View server" : "查看服务器",
        exact: true,
      })
      .click();
    await page
      .getByRole("heading", { name: "owner server", exact: true })
      .waitFor();
    assert.ok(page.url().includes("/machines/"));
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.equal(writes, 0);
    await page.close();
    await context.unrouteAll({ behavior: "wait" });
    await context.close();
  });
