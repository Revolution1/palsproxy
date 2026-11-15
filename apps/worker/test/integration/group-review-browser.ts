import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("group management works across pages, keyboard menus and ordinary-member access", async (t) => {
  const origin = "http://127.0.0.1:18851";
  const f = await circleFixture(t, { runtime: true, origin });
  const ids: string[] = [];
  for (let i = 1; i <= 51; i++) {
    const id = `10000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    ids.push(id);
    await f.db
      .prepare(
        "INSERT INTO member_groups(id,name,created_by,created_at) VALUES(?,?,?,?)",
      )
      .bind(id, "Group " + i, f.ids.owner, new Date().toISOString())
      .run();
  }
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await spaContext(browser, f, origin, "en", "owner");
  const page = await context.newPage();
  await page.goto(origin + "/#/circle?tab=groups");
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await page.getByRole("heading", { name: "Group 51", exact: true }).waitFor();
  assert.ok(page.url().includes("group_cursor=" + ids[49]));
  await page.reload();
  await page.getByRole("heading", { name: "Group 51", exact: true }).waitFor();
  const more = page.getByRole("button", {
    name: "More actions for Group 51",
    exact: true,
  });
  await more.focus();
  await page.keyboard.press("Enter");
  await page
    .getByRole("menuitem", { name: "Delete group", exact: true })
    .waitFor();
  if (process.env.PALSPROXY_SCREENSHOT_DIR)
    await page.screenshot({
      path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, "group-menu-en.png"),
      animations: "disabled",
    });
  await page.keyboard.press("Escape");
  assert.equal(
    await more.evaluate((el: HTMLElement) => document.activeElement === el),
    true,
  );
  await more.click();
  await page
    .getByRole("menuitem", { name: "Delete group", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete group", exact: true })
    .click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page
    .getByText(
      "No groups remain on this page. Return to the first page to continue.",
      { exact: true },
    )
    .waitFor();
  await page.getByRole("button", { name: "First page", exact: true }).click();
  await page.getByRole("heading", { name: "Group 1", exact: true }).waitFor();
  assert.equal(page.url().includes("group_cursor="), false);
  await context.close();
  await f.request(
    "/groups/" + ids[0],
    "owner",
    "PATCH",
    { name: "Archived group", status: "archived" },
    { "If-Match": '"1"' },
  );
  const member = await spaContext(browser, f, origin, "zh-CN", "bob");
  const memberPage = await member.newPage();
  await memberPage.goto(origin + "/#/circle?tab=groups");
  await memberPage
    .getByRole("heading", { name: "Group 2", exact: true })
    .waitFor();
  assert.equal(
    await memberPage
      .getByRole("button", { name: "创建分组", exact: true })
      .count(),
    0,
  );
  assert.equal(
    await memberPage.getByRole("button", { name: /更多操作/ }).count(),
    0,
  );
  assert.equal(
    await memberPage.getByRole("button", { name: "编辑", exact: true }).count(),
    0,
  );
  assert.equal(
    await memberPage
      .getByRole("heading", { name: "Archived group", exact: true })
      .count(),
    0,
  );
  await memberPage
    .getByRole("link", { name: "查看成员", exact: true })
    .first()
    .click();
  assert.ok(memberPage.url().includes("group_id=" + ids[1]));
  await member.close();
});
