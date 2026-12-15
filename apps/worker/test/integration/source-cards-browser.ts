import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("source cards retain selection, search, detail and use-in-subscription flows on desktop and mobile", async (t) => {
  const origin = "http://127.0.0.1:18808";
  const fixture = await circleFixture(t, { runtime: true, origin });
  let ownerSourceId = "";
  for (const [who, name] of [
    ["owner", "我的机场订阅"],
    ["bob", "Sam 的亚洲线路"],
  ]) {
    const response = await fixture.request("/sources", who, "POST", {
      name,
      kind: "manual",
      sharing: {
        visibility: who === "owner" ? "private" : "circle",
        groups: [],
        excluded_member_ids: [],
      },
      nodes: Array.from({ length: who === "owner" ? 8 : 12 }, (_, index) => ({
        name: "Synthetic node " + index,
        protocol: "ss",
        server: "edge.example.invalid",
        port: 443 + index,
        cipher: "aes-128-gcm",
        password: "synthetic-" + who,
      })),
    });
    assert.equal(response.status, 201);
    if (who === "owner") ownerSourceId = (await response.json()).id;
  }
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en",
      context = await spaContext(browser, fixture, origin, language, "owner"),
      page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error: Error) => errors.push(error.message));
    await page.goto(origin + "/#/sources");
    const cards = page.locator(".source-grid .source-card");
    await cards.nth(1).waitFor();
    const bounds = await cards.evaluateAll((elements: HTMLElement[]) =>
      elements.map((element) => {
        const r = element.getBoundingClientRect();
        return { x: r.x, y: r.y };
      }),
    );
    assert.equal(
      bounds[0].x === bounds[1].x && bounds[0].y < bounds[1].y,
      true,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-cards-${language}.png`,
        ),
        fullPage: true,
      });
    await cards.first().getByRole("checkbox").check();
    await page
      .getByRole("button", {
        name: en ? "Clear selection" : "清空选择",
        exact: true,
      })
      .click();
    assert.equal(await cards.first().getByRole("checkbox").isChecked(), false);
    await cards
      .first()
      .getByRole("button", {
        name: en ? "Use in subscription" : "用于订阅",
        exact: true,
      })
      .click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await cards
      .first()
      .getByRole("button", {
        name: en ? "View source" : "查看来源",
        exact: true,
      })
      .click();
    await page.waitForURL(/#\/sources\/[a-f0-9-]+$/);
    await page.goBack();
    await cards.nth(1).waitFor();
    const search = page.getByRole("textbox", {
      name: en ? "Search source names" : "搜索来源名称",
      exact: true,
    });
    const ownCard = cards.filter({ hasText: "我的机场订阅" });
    const friendCard = cards.filter({ hasText: "Sam 的亚洲线路" });
    await ownCard.getByRole("checkbox").check();
    await friendCard.getByRole("checkbox").check();
    await page.getByRole("combobox", {
      name: en ? "Source owner" : "来源归属", exact: true,
    }).click();
    await page.getByRole("option", {
      name: en ? "Friends' shares" : "朋友的来源", exact: true,
    }).click();
    await ownCard.waitFor({ state: "hidden" });
    await page.getByRole("button", {name: en ? "Deselect 我的机场订阅" : "取消选择 我的机场订阅", exact:true}).waitFor();
    await friendCard.waitFor();
    assert(page.url().includes("view=friends"));
    await search.fill("all");
    await page.waitForURL(/q=all/);
    await page.getByText(en ? /No matching sources/ : /没有符合筛选条件的来源/).waitFor();
    await page.getByRole("button", {
      name: en ? "Clear filters" : "清除筛选", exact: true,
    }).click();
    await cards.nth(1).waitFor();
    assert.equal(await search.inputValue(), "");
    assert.equal(await ownCard.getByRole("checkbox").isChecked(), true);
    assert.equal(await friendCard.getByRole("checkbox").isChecked(), true);
    const changeDistribution = async (action: string) => {
      const impact = await (
        await fixture.request("/sources/" + ownerSourceId + "/impact", "owner")
      ).json();
      const changed = await fixture.request(
        "/sources/" + ownerSourceId + "/lifecycle",
        "owner",
        "PUT",
        { action, impact_token: impact.impact_token },
        { "If-Match": '"' + impact.revision + '"' },
      );
      assert.equal(changed.status, 200);
    };
    await changeDistribution("pause_distribution");
    await search.fill("我的机场订阅");
    await ownCard
      .getByText(en ? "Distribution paused" : "分发已暂停", { exact: true })
      .waitFor();
    assert.equal(await ownCard.getByRole("checkbox").isDisabled(), false);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-selected-paused-${language}.png`,
        ),
        fullPage: true,
      });
    await ownCard.getByRole("checkbox").uncheck();
    assert.equal(await ownCard.getByRole("checkbox").isDisabled(), true);
    await search.fill("Sam");
    await friendCard.waitFor();
    assert.equal(await friendCard.getByRole("checkbox").isChecked(), true);
    await changeDistribution("resume_distribution");
    await page.waitForFunction(
      () => document.querySelectorAll(".source-grid .source-card").length === 1,
    );
    assert.ok((await cards.first().innerText()).includes("Sam"));
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.deepEqual(errors, []);
    await context.close();
  }
});
