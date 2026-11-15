import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("activity opens current sources and public member details, then hides removed objects in both languages", async (t) => {
  const origin = "http://127.0.0.1:18863";
  const f = await circleFixture(t, { runtime: true, origin });
  const response = await f.request("/sources", "alice", "POST", {
    name: "Weekend routes · friends and family",
    kind: "manual",
    nodes: [
      {
        name: "Node",
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic-activity-browser",
      },
    ],
  });
  assert.equal(response.status, 201);
  const source = await response.json();
  assert.equal(
    (await f.request("/me", "alice", "PATCH", { display_name: "Alice Pals" }))
      .status,
    200,
  );
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang, "alice");
    const page = await context.newPage();
    await page.goto(origin + "/#/activity");
    const main = page.locator("main");
    const sourceLink = main.getByRole("link", {
      name: source.name,
      exact: true,
    });
    await sourceLink.waitFor();
    await sourceLink.click();
    await page
      .getByRole("heading", { name: source.name, exact: true })
      .waitFor();
    assert.ok(page.url().includes("/sources/" + source.id));
    await page.goBack();
    const member = main.getByRole("button", {
      name: "Alice Pals",
      exact: true,
    });
    await member.click();
    const sheet = page.getByRole("dialog");
    await sheet
      .getByRole("heading", { name: "Alice Pals", exact: true })
      .waitFor();
    await sheet
      .getByRole("button", { name: en ? "Close" : "关闭", exact: true })
      .click();
    await sheet.waitFor({ state: "hidden" });
    await page.waitForFunction(
      () => document.activeElement?.textContent === "Alice Pals",
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `activity-targets-${lang}.png`,
        ),
        animations: "disabled",
      });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
      false,
    );
    await f.db
      .prepare("UPDATE sources SET deleted_at=? WHERE id=?")
      .bind(new Date().toISOString(), source.id)
      .run();
    await page.reload();
    await main
      .getByText(
        en
          ? "Object removed or currently unavailable"
          : "对象已移除或当前不可查看",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      await main.getByRole("link", { name: source.name, exact: true }).count(),
      0,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `activity-unavailable-${lang}.png`,
        ),
        animations: "disabled",
      });
    await f.db
      .prepare("UPDATE sources SET deleted_at=NULL WHERE id=?")
      .bind(source.id)
      .run();
    await context.close();
  }
});
