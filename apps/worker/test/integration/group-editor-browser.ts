import {
  activateWithKeyboard,
  assertAuditSurface,
} from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("group editor protects name-only and combined drafts on dismissal", async (t) => {
  const origin = "http://127.0.0.1:18847";
  const f = await circleFixture(t, { runtime: true, origin });
  const group = await (
    await f.request("/groups", "owner", "POST", { name: "Travel friends" })
  ).json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang, "owner");
    const page = await context.newPage();
    await page.goto(origin + "/#/circle?tab=groups");
    const card = page.locator("tbody tr").filter({
      has: page.getByRole("heading", { name: "Travel friends", exact: true }),
    });
    let writes = 0;
    page.on("request", (r: any) => {
      if (["PATCH", "PUT"].includes(r.method())) writes++;
    });
    for (const combined of [false, true]) {
      await activateWithKeyboard(
        card.getByRole("button", { name: en ? "Edit" : "编辑", exact: true }),
      );
      const editor = page.getByRole("dialog");
      const name = editor.getByLabel(en ? "Group name" : "分组名称", {
        exact: true,
      });
      await name.fill("Unsaved name");
      if (combined) await editor.getByRole("checkbox").first().check();
      await page.keyboard.press("Escape");
      const confirm = page.getByRole("alertdialog");
      await confirm.waitFor();
      const keep = confirm.getByRole("button", {
        name: en ? "Keep editing" : "继续编辑",
        exact: true,
      });
      await keep.and(page.locator(":focus")).waitFor({ timeout: 5000 });
      await page.keyboard.press("Enter");
      await confirm.waitFor({ state: "hidden", timeout: 5000 });
      assert.equal(await name.inputValue(), "Unsaved name");
      if (combined)
        assert.equal(
          await editor.getByRole("checkbox").first().isChecked(),
          true,
        );
      await page.keyboard.press("Escape");
      await confirm.waitFor();
      if (combined && process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `group-editor-draft-${lang}.png`,
          ),
          fullPage: false,
          animations: "disabled",
        });
      await activateWithKeyboard(
        confirm.getByRole("button", {
          name: en ? "Discard and leave" : "放弃修改并离开",
          exact: true,
        }),
      );
      await editor.waitFor({ state: "hidden" });
    }
    assert.equal(writes, 0);
    const stored = await (await f.request("/groups", "owner")).json();
    assert.equal(
      stored.items.find((g: any) => g.id === group.id).name,
      "Travel friends",
    );
    assert.deepEqual(
      stored.items.find((g: any) => g.id === group.id).member_ids,
      [],
    );
    await activateWithKeyboard(
      card.getByRole("button", { name: en ? "Edit" : "编辑", exact: true }),
    );
    const editor = page.getByRole("dialog");
    await editor
      .getByLabel(en ? "Group name" : "分组名称", { exact: true })
      .fill("Saved together");
    await editor.getByRole("checkbox").first().check();
    const patch = origin + "/api/v1/groups/" + group.id;
    await page.route(patch, (route: any) => route.abort("failed"));
    await activateWithKeyboard(
      editor.getByRole("button", {
        name: en ? "Save group" : "保存分组",
        exact: true,
      }),
    );
    const confirm = page.getByRole("dialog", {
      name: en ? "Confirm group change" : "确认分组变更",
      exact: true,
    });
    await activateWithKeyboard(
      confirm.getByRole("button", {
        name: en ? "Confirm save" : "确认保存",
        exact: true,
      }),
    );
    await confirm.getByRole("alert").waitFor();
    await activateWithKeyboard(
      confirm.getByRole("button", {
        name: en ? "Cancel" : "取消",
        exact: true,
      }),
    );
    assert.equal(
      await editor
        .getByLabel(en ? "Group name" : "分组名称", { exact: true })
        .inputValue(),
      "Saved together",
    );
    assert.equal(await editor.getByRole("checkbox").first().isChecked(), true);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `group-editor-retry-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    await page.unroute(patch);
    const saved = page.waitForResponse(
      (r: any) => r.url() === patch && r.request().method() === "PATCH",
    );
    await activateWithKeyboard(
      editor.getByRole("button", {
        name: en ? "Save group" : "保存分组",
        exact: true,
      }),
    );
    await activateWithKeyboard(
      confirm.getByRole("button", {
        name: en ? "Confirm save" : "确认保存",
        exact: true,
      }),
    );
    assert.equal((await saved).status(), 200);
    await editor.waitFor({ state: "hidden" });
    const updated = (
      await (await f.request("/groups", "owner")).json()
    ).items.find((g: any) => g.id === group.id);
    assert.equal(updated.name, "Saved together");
    assert.equal(updated.member_ids.length, 1);
    assert.equal(writes, 2);
    await f.request(
      "/groups/" + group.id,
      "owner",
      "PATCH",
      { name: "Travel friends", status: "active", member_ids: [] },
      { "If-Match": `"${updated.revision}"` },
    );
    await page.reload();
    await activateWithKeyboard(
      card.getByRole("button", { name: en ? "Edit" : "编辑", exact: true }),
    );
    await editor
      .getByLabel(en ? "Group name" : "分组名称", { exact: true })
      .fill("Name only");
    const renamed = page.waitForResponse(
      (r: any) => r.url() === patch && r.request().method() === "PATCH",
    );
    await activateWithKeyboard(
      editor.getByRole("button", {
        name: en ? "Save group" : "保存分组",
        exact: true,
      }),
    );
    const response = await renamed;
    assert.equal(response.status(), 200);
    assert.equal(
      Object.hasOwn(response.request().postDataJSON(), "member_ids"),
      false,
    );
    await editor.waitFor({ state: "hidden" });
    await f.request(
      "/groups/" + group.id,
      "owner",
      "PATCH",
      { name: "Travel friends", status: "active" },
      { "If-Match": `"${updated.revision + 2}"` },
    );
    await assertAuditSurface(page);
    await context.close();
  }
});
