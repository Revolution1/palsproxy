import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("compare group cards with demo and let managers inspect archived membership", async (t) => {
  const demoURL = process.env.PALSPROXY_DEMO_URL,
    output = process.env.PALSPROXY_SCREENSHOT_DIR;
  assert.ok(demoURL && output);
  const origin = "http://127.0.0.1:18846";
  const f = await circleFixture(t, { runtime: true, origin });
  for (const [who, display_name] of [
    ["owner", "Alex"],
    ["alice", "Lily"],
    ["bob", "Sam"],
  ])
    await f.request("/me", who, "PATCH", { display_name });
  for (const [name, member_ids] of [
    ["好友", [f.ids.owner, f.ids.alice, f.ids.bob]],
    ["旅行伙伴", [f.ids.owner, f.ids.bob]],
  ] as const) {
    const g = await (
      await f.request("/groups", "owner", "POST", { name })
    ).json();
    assert.equal(
      (
        await f.request(
          `/groups/${g.id}/members`,
          "owner",
          "PUT",
          { member_ids },
          { "If-Match": '"1"' },
        )
      ).status,
      200,
    );
  }
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const mobile of [false, true]) {
    const viewport = mobile
      ? { width: 375, height: 844 }
      : { width: 1440, height: 1000 };
    const demo = await browser.newContext({ viewport });
    const live = await spaContext(browser, f, origin, "zh-CN", "owner");
    for (const [index, context] of [demo, live].entries()) {
      const page = await context.newPage();
      await page.setViewportSize(viewport);
      await page.goto((index ? origin : demoURL) + "/#/circle?tab=groups");
      const card = page.locator("article").filter({
        has: page.getByRole("heading", { name: "旅行伙伴", exact: true }),
      });
      await card.waitFor();
      await page.waitForLoadState("networkidle");
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await page.screenshot({
        path: resolve(
          output,
          `group-pair-${index ? "live" : "demo"}-${mobile ? "mobile" : "desktop"}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
      await page.getByRole("button", { name: "创建分组", exact: true }).click();
      await page
        .getByRole("dialog")
        .getByLabel("分组名称", { exact: true })
        .waitFor();
      await page.screenshot({
        path: resolve(
          output,
          `group-create-pair-${index ? "live" : "demo"}-${mobile ? "mobile" : "desktop"}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      if (index) {
        await page.goto(origin + "/#/admin/groups");
        await page.getByRole("heading", { name: "旅行伙伴", exact: true }).waitFor();
        await page.waitForLoadState("networkidle");
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await page.screenshot({ path: resolve(output, `group-admin-live-${mobile ? "mobile" : "desktop"}.png`), fullPage: true, animations: "disabled" });
        await page.goto(origin + "/#/circle?tab=groups");
        await card.waitFor();
      }
      await card
        .getByRole("button", { name: index ? "编辑" : "管理分组", exact: true })
        .click();
      await page.getByRole("dialog").waitFor();
      await page.getByRole("dialog").getByRole("checkbox").first().waitFor();
      await page.screenshot({
        path: resolve(
          output,
          `group-editor-pair-${index ? "live" : "demo"}-${mobile ? "mobile" : "desktop"}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      if (index && mobile) {
        const archived = page.waitForResponse(
          (r: any) => r.request().method() === "PATCH",
        );
        await card
          .getByRole("button", { name: "旅行伙伴的更多操作", exact: true })
          .click();
        await page.getByRole("menuitem", { name: "归档", exact: true }).click();
        await page
          .getByRole("dialog", { name: "确认分组变更", exact: true })
          .getByRole("button", { name: "确认保存", exact: true })
          .click();
        assert.equal((await archived).status(), 200);
        await card
          .getByText("2 位有效成员 · 已归档", { exact: true })
          .waitFor();
        await card.getByRole("link", { name: "查看成员", exact: true }).click();
        await page.waitForFunction(
          () => document.querySelectorAll("article").length === 2,
        );
        await page.reload();
        await page.waitForFunction(
          () => document.querySelectorAll("article").length === 2,
        );
        assert.equal(
          await page.getByRole("combobox").last().innerText(),
          "旅行伙伴 · 已归档",
        );
      }
      await context.close();
    }
  }
});
