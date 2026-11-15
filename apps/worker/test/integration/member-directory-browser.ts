import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("members can search and filter the directory with reload, tab and clear recovery", async (t) => {
  const origin = "http://127.0.0.1:18837";
  const f = await circleFixture(t, { runtime: true, origin });
  const group = await (
    await f.request("/groups", "owner", "POST", { name: "Travel" })
  ).json();
  assert.equal(
    (
      await f.request(
        `/groups/${group.id}/members`,
        "owner",
        "PUT",
        { member_ids: [f.ids.bob] },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en";
    const context = await spaContext(browser, f, origin, language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(origin + "/#/circle");
    const search = page.getByRole("textbox", {
      name: en ? "Search nicknames" : "搜索昵称",
      exact: true,
    });
    await search.waitFor();
    const groupControl = page.getByRole("combobox", { name: en ? "Filter members by group" : "按分组查看成员" });
    assert.equal((await search.boundingBox()).height, (await groupControl.boundingBox()).height);
    await page.getByRole("heading", { name: "bob", exact: true }).waitFor();
    await page
      .getByRole("combobox", {
        name: en ? "Filter members by group" : "按分组查看成员",
      })
      .click();
    await page.getByRole("option", { name: "Travel", exact: true }).click();
    await page.waitForURL((url: URL) => url.hash.includes("group_id="));
    await page.getByRole("heading", { name: "bob", exact: true }).waitFor();
    await search.fill("alice");
    await page
      .getByText(
        en
          ? "No members match these filters. Adjust or clear the filters."
          : "没有符合筛选条件的成员，请调整或清除筛选。",
        { exact: true },
      )
      .waitFor();
    await page.reload();
    await search.waitFor();
    assert.equal(await search.inputValue(), "alice");
    await page
      .getByRole("tab", {
        name: en ? "Member groups" : "成员分组",
        exact: true,
      })
      .click();
    await page
      .getByRole("tab", { name: en ? "Members" : "圈内成员", exact: true })
      .click();
    assert.equal(await search.inputValue(), "alice");
    await page
      .getByRole("button", {
        name: en ? "Clear filters" : "清除筛选",
        exact: true,
      })
      .click();
    await page.getByRole("heading", { name: "alice", exact: true }).waitFor();
    assert.equal(
      new URLSearchParams(page.url().split("?")[1]).has("group_id"),
      false,
    );
    assert.equal(await search.inputValue(), "");
    await search.fill("BOB");
    await page.getByRole("heading", { name: "bob", exact: true }).waitFor();
    await page.waitForLoadState("networkidle");
    assert.equal(
      await page.getByRole("heading", { name: "alice", exact: true }).count(),
      0,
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
          `member-directory-${language}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    await context.close();
  }
});
