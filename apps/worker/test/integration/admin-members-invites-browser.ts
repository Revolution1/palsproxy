import { activateWithKeyboard, assertAuditSurface, launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";

for (const lang of ["zh-CN", "en"])
  test(`admin members and invitation recovery ${lang}`, async (t) => {
    const origin = "http://127.0.0.1:18829";
    const f = await circleFixture(t, { runtime: true, origin });
    const invitation = await (
      await f.request("/invitations", "owner", "POST", {})
    ).json();
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const context = await spaContext(browser, f, origin, lang, "owner");
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e: Error) => errors.push(e.message));
    await page.goto(origin + "/#/admin");
    await page
      .getByRole("heading", {
        name: lang === "en" ? "Administration overview" : "管理概览",
        exact: true,
      })
      .waitFor();
    const inventory = page.getByRole("button", {
      name: lang === "en" ? "Site counts" : "站点统计",
      exact: true,
    });
    await inventory.waitFor();
    assert.equal(await inventory.getAttribute("aria-expanded"), "false");
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        "admin-overview-" + lang + ".png",
      ),
      fullPage: true,
    });
    await activateWithKeyboard(inventory);
    await page
      .getByRole("heading", {
        name: lang === "en" ? "Active members" : "有效成员",
      })
      .waitFor();
    assert.equal(await page.locator('a[href="#/admin/groups"]').count(), 0);
    await page.goto(origin + "/#/admin/groups");
    await page.waitForURL("**/#/circle?tab=groups");
    await page
      .getByRole("heading", {
        name: lang === "en" ? "Member groups" : "成员分组",
        exact: true,
      })
      .waitFor();
    await page.goto(origin + "/#/admin/users");
    await page
      .getByRole("textbox", {
        name: lang === "en" ? "Search nicknames" : "搜索昵称",
      })
      .fill("alice");
    const member = page.getByRole("row").filter({ hasText: "alice" });
    await member.waitFor();
    const details = member.getByRole("button", {
      name: /Details|详情/,
    });
    const bounds = await details.boundingBox();
    assert(bounds && bounds.x + bounds.width <= await page.evaluate(() => innerWidth));
    await page.reload();
    assert.equal(
      await page
        .getByRole("textbox", {
          name: lang === "en" ? "Search nicknames" : "搜索昵称",
        })
        .inputValue(),
      "alice",
    );
    await page.getByRole("row").filter({ hasText: "alice" }).waitFor();
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        `admin-users-${lang}.png`,
      ),
      fullPage: true,
    });
    await page.goto(origin + "/#/admin/invitations");
    const recover = lang === "en" ? "Recover link" : "恢复链接";
    await activateWithKeyboard(
      page.getByRole("button", { name: recover, exact: true }),
    );
    await activateWithKeyboard(
      page
        .getByRole("dialog")
        .getByRole("button", { name: recover, exact: true }),
    );
    const secret = page.getByRole("textbox", {
      name: lang === "en" ? "Invitation link" : "邀请链接",
      exact: true,
    });
    await secret.waitFor();
    assert.equal(await secret.inputValue(), invitation.url);
    await activateWithKeyboard(
      page
        .getByRole("dialog")
        .getByRole("button", {
          name: lang === "en" ? "Close" : "关闭",
          exact: true,
        }),
    );
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.equal(await secret.count(), 0);
    await activateWithKeyboard(
      page.getByRole("button", { name: recover, exact: true }),
    );
    assert.equal(await secret.count(), 0);
    await activateWithKeyboard(
      page
        .getByRole("dialog")
        .getByRole("button", {
          name: lang === "en" ? "Close" : "关闭",
          exact: true,
        }),
    );
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        `admin-invites-${lang}.png`,
      ),
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.deepEqual(errors, []);
    await assertAuditSurface(page);
    await context.close();
  });

test("invitation filters apply before pagination and previous restores the filtered page", async (t) => {
  const origin = "http://127.0.0.1:18829";
  const f = await circleFixture(t, { runtime: true, origin });
  const now = Math.floor(Date.now() / 1000);
  await f.db.batch(Array.from({ length: 102 }, (_, i) => {
    const id = `10000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    return f.db.prepare(
      "INSERT INTO invitations(id,token_hash,email,created_by,created_at,expires_at) VALUES(?,?,?,?,?,?)",
    ).bind(id, crypto.randomUUID(), `guest${i}@example.invalid`, f.ids.owner, now, now + (i === 0 ? -1 : 3600));
  }));
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await spaContext(browser, f, origin, "zh-CN", "owner");
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(origin + "/#/admin/invites?status=active");
  const email = (i: number) => page.getByText(`guest${i}@example.invalid`, { exact: true }).first();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await email(1).waitFor();
  await button("下一页").click();
  await email(51).waitFor();
  await button("下一页").click();
  await email(101).waitFor();
  await button("上一页").click();
  await email(51).waitFor();
  assert.ok(page.url().includes("status=active"));
  await page.getByPlaceholder("搜索邮箱").fill("GUEST101");
  await email(101).waitFor();
  assert.ok(!page.url().includes("cursor="));
  await page.reload();
  await email(101).waitFor();
  await button("邀请朋友").click();
  const draft = page.getByRole("dialog").locator("#invite-email");
  await draft.fill("draft@example.invalid");
  await page.keyboard.press("Escape");
  await button("继续编辑").click();
  await page.getByRole("alertdialog").waitFor({ state: "hidden" });
  assert.equal(await draft.inputValue(), "draft@example.invalid");
  await page.keyboard.press("Escape");
  await button("放弃修改并离开").click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
});
