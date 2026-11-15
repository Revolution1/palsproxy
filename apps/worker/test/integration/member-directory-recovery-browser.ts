import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("directory group retries recover the failed page and retain selected filters", async (t) => {
  const origin = "http://127.0.0.1:18839";
  const f = await circleFixture(t, { runtime: true, origin });
  const groupId = (index: number) =>
    `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
  for (let index = 1; index <= 51; index++) {
    await f.db
      .prepare(
        "INSERT INTO member_groups(id,name,created_by,created_at) VALUES(?,?,?,?)",
      )
      .bind(
        groupId(index),
        `Group ${index}`,
        f.ids.owner,
        new Date().toISOString(),
      )
      .run();
  }
  await f.db
    .prepare("INSERT INTO member_group_members(group_id,member_id) VALUES(?,?)")
    .bind(groupId(51), f.ids.bob)
    .run();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en";
    const context = await spaContext(browser, f, origin, language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    let failFirst = true;
    let failNext = true;
    const requests: string[] = [];
    await page.route(origin + "/api/v1/groups*", async (route: any) => {
      const cursor =
        new URL(route.request().url()).searchParams.get("cursor") ?? "";
      requests.push(cursor);
      if (!cursor && failFirst) {
        failFirst = false;
        return route.abort("failed");
      }
      if (cursor && failNext) {
        failNext = false;
        return route.abort("failed");
      }
      return route.fallback();
    });
    await page.goto(origin + "/#/circle?group_id=" + groupId(51) + "&q=bob");
    const select = page.getByRole("combobox", {
      name: en ? "Filter members by group" : "按分组查看成员",
    });
    const retry = page.getByRole("button", {
      name: en ? "Check again" : "重新检查",
      exact: true,
    });
    await retry.waitFor();
    await page.getByRole("heading", { name: "bob", exact: true }).waitFor();
    assert.ok(
      (await select.innerText()).includes(
        en ? "Selected group" : "当前选定分组",
      ),
    );
    await retry.click();
    const more = page.getByRole("button", {
      name: en ? "Load more groups" : "加载更多分组",
      exact: true,
    });
    await more.waitFor();
    await more.click();
    await retry.waitFor();
    assert.equal(await more.count(), 0);
    assert.equal(
      await page
        .getByRole("textbox", {
          name: en ? "Search nicknames" : "搜索昵称",
          exact: true,
        })
        .inputValue(),
      "bob",
    );
    assert.ok(page.url().includes(groupId(51)));
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `directory-group-retry-${language}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    await retry.click();
    await page.waitForFunction(() =>
      document
        .querySelector(
          '[role="combobox"][aria-label*="group"], [role="combobox"][aria-label="按分组查看成员"]',
        )
        ?.textContent?.includes("Group 51"),
    );
    assert.deepEqual(requests, ["", "", groupId(50), groupId(50)]);
    assert.equal(await retry.count(), 0);
    assert.equal(await more.count(), 0);
    await select.click();
    assert.equal(await page.getByRole("option").count(), 52);
    await page
      .getByRole("option", {
        name: en ? "All groups" : "所有分组",
        exact: true,
      })
      .click();
    await page.waitForLoadState("networkidle");
    assert.ok(!page.url().includes("group_id="));
    assert.ok(page.url().includes("q=bob"));
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await context.close();
  }
});
