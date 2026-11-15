import { activateWithKeyboard, launchBrowser, spaContext, assertAuditSurface } from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";


test("group creation protects drafts and retries a lost response without duplication", async (t) => {
  const origin = "http://127.0.0.1:18849";
  const f = await circleFixture(t, { runtime: true, origin });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const output = process.env.PALSPROXY_SCREENSHOT_DIR;
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang, "owner");
    const page = await context.newPage();
    await page.goto(origin + "/#/circle?tab=groups");
    await activateWithKeyboard(
      page.getByRole("button", {
        name: en ? "Create group" : "创建分组",
        exact: true,
      }),
    );
    const modal = page.getByRole("dialog");
    const input = modal.getByLabel(en ? "Group name" : "分组名称", {
      exact: true,
    });
    const submit = modal.getByRole("button", {
      name: en ? "Create group" : "创建分组",
      exact: true,
    });
    await input.fill("   ");
    await activateWithKeyboard(submit);
    assert.equal(await input.getAttribute("aria-invalid"), "true");
    const name = "Travel friends " + lang;
    await input.fill(name);
    await page.keyboard.press("Escape");
    const confirm = page.getByRole("alertdialog");
    await activateWithKeyboard(
      confirm.getByRole("button", {
        name: en ? "Keep editing" : "继续编辑",
        exact: true,
      }),
    );
    assert.equal(await input.inputValue(), name);
    if (output)
      await page.screenshot({
        path: resolve(output, `group-create-${lang}.png`),
        animations: "disabled",
      });
    let first = true;
    const keys: string[] = [];
    await page.route(origin + "/api/v1/groups", async (route: any) => {
      if (route.request().method() !== "POST") return route.fallback();
      keys.push(route.request().headers()["idempotency-key"]);
      if (!first) return route.fallback();
      first = false;
      const response = await f.request(
        "/groups",
        "owner",
        "POST",
        route.request().postDataJSON(),
        { "Idempotency-Key": keys[0] },
      );
      assert.equal(response.status, 201);
      await route.abort("failed");
    });
    await activateWithKeyboard(submit);
    await modal.getByRole("alert").waitFor();
    assert.equal(await input.inputValue(), name);
    if (output)
      await page.screenshot({
        path: resolve(output, `group-create-retry-${lang}.png`),
        animations: "disabled",
      });
    await activateWithKeyboard(submit);
    await modal.waitFor({ state: "hidden" });
    assert.equal(keys.length, 2);
    assert.equal(keys[0], keys[1]);
    const groups = await (await f.request("/groups", "owner")).json();
    assert.equal(groups.items.filter((g: any) => g.name === name).length, 1);
    await activateWithKeyboard(
      page.getByRole("button", {
        name: en ? "Create group" : "创建分组",
        exact: true,
      }),
    );
    await input.fill("Discard this group");
    await activateWithKeyboard(
      modal.getByRole("button", { name: en ? "Cancel" : "取消", exact: true }),
    );
    await activateWithKeyboard(
      confirm.getByRole("button", {
        name: en ? "Discard and leave" : "放弃修改并离开",
        exact: true,
      }),
    );
    await modal.waitFor({ state: "hidden" });
    assert.equal(keys.length, 2);
    await assertAuditSurface(page);
    await context.close();
  }
});
