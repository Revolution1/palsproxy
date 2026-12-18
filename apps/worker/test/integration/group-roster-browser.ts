import {
  activateWithKeyboard,
  assertAuditSurface,
} from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("ordinary members open group rosters, retain group across pages and inspect profiles", async (t) => {
  const origin = "http://127.0.0.1:18845";
  const f = await circleFixture(t, { runtime: true, origin });
  const group = await (
    await f.request("/groups", "alice", "POST", { name: "Travel friends" })
  ).json();
  const ids: string[] = [];
  for (let index = 0; index < 52; index++) {
    const id = crypto.randomUUID();
    ids.push(id);
    await f.db
      .prepare(
        "INSERT INTO members(id,normalized_email,display_name,role,status,created_at) VALUES(?,?,?,'member','active',?)",
      )
      .bind(
        id,
        `roster${index}@example.invalid`,
        `A${String(index).padStart(2, "0")} ${index === 0 ? "Travel".repeat(12) : "friend"}`,
        new Date().toISOString(),
      )
      .run();
  }
  assert.equal(
    (
      await f.request(
        `/groups/${group.id}/members`,
        "alice",
        "PUT",
        { member_ids: ids },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(
      origin + "/#/circle?tab=groups&q=stale&cursor=" + crypto.randomUUID(),
    );
    const card = page.locator("tbody tr").filter({
      has: page.getByRole("heading", { name: "Travel friends", exact: true }),
    });
    await card.waitFor();
    assert.equal(await card.getByRole("listitem").count(), 3);
    await card
      .getByText(en ? "And 49 other members" : "另有 49 位成员", {
        exact: true,
      })
      .waitFor();
    assert.equal(
      await card
        .getByRole("button", { name: en ? "Edit" : "编辑", exact: true })
        .count(),
      1,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `group-roster-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    await activateWithKeyboard(
      card.getByRole("link", {
        name: en ? "View members" : "查看成员",
        exact: true,
      }),
    );
    await page.waitForFunction(() => location.hash.includes("tab=members"));
    await page.waitForLoadState("networkidle");
    assert.equal(
      new URLSearchParams(page.url().split("?")[1]).get("group_id"),
      group.id,
    );
    assert.equal(page.url().includes("q=stale"), false);
    assert.equal(await page.locator("article").count(), 50);
    const next = page.getByRole("button", {
      name: en ? "Next page" : "下一页",
      exact: true,
    });
    const nextPage = page.waitForResponse((response: any) => {
      const url = new URL(response.url());
      return (
        url.pathname === "/api/v1/members" && url.searchParams.has("cursor")
      );
    });
    await activateWithKeyboard(next);
    assert.equal((await nextPage).status(), 200);
    await page.waitForFunction(
      () => document.querySelectorAll("article").length === 2,
    );
    assert.equal(await page.locator("article").count(), 2);
    await page.reload();
    await page.waitForFunction(
      () => document.querySelectorAll("article").length === 2,
    );
    assert.equal(await page.locator("article").count(), 2);
    await activateWithKeyboard(
      page
        .locator("article")
        .first()
        .getByRole("button", {
          name: en ? "View profile & shares" : "查看资料与分享",
          exact: true,
        }),
    );
    await page.getByRole("dialog").waitFor();
    await assertAuditSurface(page);
    await context.close();
  }
});
