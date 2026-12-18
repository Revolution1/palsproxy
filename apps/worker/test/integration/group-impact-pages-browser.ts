import {activateWithKeyboard,assertAuditSurface} from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { manyGroupShares } from "../fixtures/group-impact-many.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("all sharing effects remain browsable with recoverable pages and explicit snapshot restart", async (t) => {
  const origin = "http://127.0.0.1:18849";
  const f = await circleFixture(t, { runtime: true, origin });
  const { group, sources } = await manyGroupShares(f);
  await f.db
    .prepare("UPDATE sources SET name=? WHERE id=?")
    .bind("LongSharedSourceName".repeat(4), sources[0].id)
    .run();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang, "owner"),
      page = await context.newPage();
    await page.goto(origin + "/#/circle?tab=groups");
    const card = page.locator("tbody tr").filter({
      has: page.getByRole("heading", { name: group.name, exact: true }),
    });
    const open = async () => {
      await activateWithKeyboard(card
        .getByRole("button", {
          name: en
            ? `More actions for ${group.name}`
            : `${group.name}的更多操作`,
          exact: true,
        }));
      await activateWithKeyboard(page
        .getByRole("menuitem", { name: en ? "Archive" : "归档", exact: true }));
    };
    const confirm = page.getByRole("dialog", {
      name: en ? "Confirm group change" : "确认分组变更",
      exact: true,
    });
    const region = confirm.getByRole("region", {
      name: en ? "Related source effects" : "关联来源影响",
    });
    const more = confirm.getByRole("button", {
      name: en ? "Load more sources" : "加载更多来源",
      exact: true,
    });
    const save = confirm.getByRole("button", {
      name: en ? "Confirm save" : "确认保存",
      exact: true,
    });
    const pageRoute = origin + `/api/v1/groups/${group.id}/preview?cursor=*`;
    let fail = true;
    const cursors: string[] = [];
    await page.route(pageRoute, async (route: any) => {
      cursors.push(new URL(route.request().url()).searchParams.get("cursor")!);
      if (fail) {
        fail = false;
        await route.abort("failed");
      } else await route.fallback();
    });
    await open();
    await more.waitFor();
    assert.equal(await region.locator("section").count(), 50);
    const viewport = region.locator('[data-slot="scroll-area-viewport"]');
    await viewport.focus();
    await page.keyboard.press("End");
    await page.waitForFunction(
      () =>
        document.querySelector<HTMLElement>(
          '[data-slot="scroll-area-viewport"]',
        )!.scrollTop > 0,
    );
    await activateWithKeyboard(more);
    const retry = confirm.getByRole("button", {
      name: en ? "Check again" : "重新检查",
      exact: true,
    });
    await retry.waitFor();
    assert.equal(await region.locator("section").count(), 50);
    assert.equal(await save.isDisabled(), true);
    await activateWithKeyboard(retry);
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[data-slot="scroll-area"] section')
          .length === 52,
    );
    assert.equal(cursors[0], cursors[1]);
    assert.equal(
      new Set(await region.getByRole("heading").allTextContents()).size,
      52,
    );
    assert.equal(await more.count(), 0);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await viewport.evaluate((el: HTMLElement) => {
      el.scrollTo({ top: 0, behavior: "instant" });
    });
    await page.waitForFunction(
      () =>
        document.querySelector<HTMLElement>(
          '[data-slot="scroll-area-viewport"]',
        )!.scrollTop === 0,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `group-impact-pages-${lang}.png`,
        ),
        animations: "disabled",
      });
    await activateWithKeyboard(confirm
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true }));
    await open();
    await more.waitFor();
    const current = (
      await (await f.request("/groups", "owner")).json()
    ).items.find((g: any) => g.id === group.id);
    assert.equal(
      (
        await f.request(
          `/groups/${group.id}/members`,
          "owner",
          "PUT",
          { member_ids: [f.ids.owner, f.ids.bob] },
          { "If-Match": `"${current.revision}"` },
        )
      ).status,
      200,
    );
    const changedRoster = page.waitForResponse((r: any) =>
      r.url().includes("/preview?cursor="),
    );
    await activateWithKeyboard(more);
    assert.equal((await changedRoster).status(), 409);
    await confirm
      .getByRole("button", {
        name: en ? "Refresh preview" : "重新预览",
        exact: true,
      })
      .waitFor();
    await activateWithKeyboard(confirm
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true }));
    await open();
    await more.waitFor();
    await f.db
      .prepare("UPDATE sources SET name=? WHERE id=?")
      .bind("Changed " + lang, sources.at(-1)!.id)
      .run();
    const stale = page.waitForResponse((r: any) =>
      r.url().includes("/preview?cursor="),
    );
    await activateWithKeyboard(more);
    assert.equal((await stale).status(), 409);
    const restart = confirm.getByRole("button", {
      name: en ? "Refresh preview" : "重新预览",
      exact: true,
    });
    await restart.waitFor();
    assert.equal(await save.isDisabled(), true);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `group-impact-pages-stale-${lang}.png`,
        ),
        animations: "disabled",
      });
    await activateWithKeyboard(restart);
    await more.waitFor();
    assert.equal(await region.locator("section").count(), 50);
    await activateWithKeyboard(more);
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[data-slot="scroll-area"] section')
          .length === 52,
    );
    await region
      .getByRole("heading", { name: "Changed " + lang, exact: true })
      .waitFor();
    const applied = page.waitForResponse(
      (r: any) =>
        r.request().method() === "PATCH" &&
        r.url().endsWith("/groups/" + group.id),
    );
    await activateWithKeyboard(save);
    assert.equal((await applied).status(), 200);
    await confirm.waitFor({ state: "hidden" });
    const stored = (
      await (await f.request("/groups", "owner")).json()
    ).items.find((g: any) => g.id === group.id);
    assert.equal(stored.status, "archived");
    await f.request(
      `/groups/${group.id}`,
      "owner",
      "PATCH",
      { name: group.name, status: "active" },
      { "If-Match": `"${stored.revision}"` },
    );
    await assertAuditSurface(page);await context.close();
  }
});
