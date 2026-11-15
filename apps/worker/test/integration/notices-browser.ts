import { activateWithKeyboard, assertAuditSurface, launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";

for (const lang of ["zh-CN", "en"])
  test("notice publication and withdrawal browser " + lang, async (t) => {
    const origin = "http://127.0.0.1:18839";
    const f = await circleFixture(t, { runtime: true, origin });
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const admin = await spaContext(browser, f, origin, lang, "owner"),
      member = await spaContext(browser, f, origin, lang, "alice");
    const ap = await admin.newPage(),
      mp = await member.newPage();
    const errors: string[] = [];
    for (const p of [ap, mp])
      p.on("pageerror", (e: Error) => errors.push(e.message));
    await ap.goto(origin + "/#/admin/notices");
    await activateWithKeyboard(
      ap.getByRole("button", {
        name: lang === "en" ? "New announcement" : "新建公告",
        exact: true,
      }),
    );
    await ap
      .getByRole("textbox", {
        name: lang === "en" ? "Announcement title" : "公告标题",
        exact: true,
      })
      .fill("Weekend maintenance");
    const body =
      "Expected maintenance: 02:00–02:15.\n<img src=x onerror=window.__noticeXss=1>";
    await ap
      .getByRole("textbox", {
        name: lang === "en" ? "Announcement body" : "公告正文",
        exact: true,
      })
      .fill(body);
    const created = ap.waitForResponse(
      (r: any) =>
        r.url().endsWith("/api/v1/admin/notices") &&
        r.request().method() === "POST",
    );
    await activateWithKeyboard(
      ap.getByRole("button", {
        name: lang === "en" ? "Save draft" : "保存草稿",
        exact: true,
      }),
    );
    assert.equal((await created).status(), 201);
    await ap.getByRole("dialog").waitFor({ state: "hidden" });
    await mp.goto(origin + "/#/notices");
    await mp
      .getByText(
        lang === "en" ? "No notices to display." : "当前没有可显示的公告。",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      await mp
        .getByRole("heading", { name: "Weekend maintenance", exact: true })
        .count(),
      0,
    );
    await activateWithKeyboard(
      ap.getByRole("button", {
        name: lang === "en" ? "Publish" : "发布",
        exact: true,
      }),
    );
    await activateWithKeyboard(
      ap.getByRole("alertdialog").getByRole("button").last(),
    );
    await mp
      .getByRole("heading", { name: "Weekend maintenance", exact: true })
      .waitFor();
    assert.equal(
      await mp.evaluate(() => Reflect.get(window, "__noticeXss")),
      undefined,
    );
    await mp.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        "notices-reader-" + lang + ".png",
      ),
      fullPage: true,
    });
    await ap.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        "notices-admin-" + lang + ".png",
      ),
      fullPage: true,
    });
    await activateWithKeyboard(
      ap.getByRole("button", {
        name: lang === "en" ? "Withdraw" : "撤下",
        exact: true,
      }),
    );
    await activateWithKeyboard(
      ap.getByRole("alertdialog").getByRole("button").last(),
    );
    await mp
      .getByRole("heading", { name: "Weekend maintenance", exact: true })
      .waitFor({ state: "hidden" });
    await activateWithKeyboard(
      ap.getByRole("button", {
        name: lang === "en" ? "Edit draft" : "编辑草稿",
        exact: true,
      }),
    );
    await ap
      .getByRole("textbox", {
        name: lang === "en" ? "Announcement title" : "公告标题",
        exact: true,
      })
      .fill("Updated maintenance");
    await activateWithKeyboard(
      ap.getByRole("button", {
        name: lang === "en" ? "Save draft" : "保存草稿",
        exact: true,
      }),
    );
    await ap.getByRole("dialog").waitFor({ state: "hidden" });
    await ap.reload();
    await ap
      .getByRole("heading", { name: "Updated maintenance", exact: true })
      .waitFor();
    assert.equal(
      await mp
        .getByRole("heading", { name: "Updated maintenance", exact: true })
        .count(),
      0,
    );
    for (const p of [ap, mp])
      assert.equal(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
    assert.deepEqual(errors, []);
    await assertAuditSurface(ap);
    await admin.close();
    await assertAuditSurface(mp);
    await member.close();
  });
