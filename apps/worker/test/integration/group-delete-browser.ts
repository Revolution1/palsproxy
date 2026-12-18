import {
  activateWithKeyboard,
  assertAuditSurface,
} from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { manyGroupShares } from "../fixtures/group-impact-many.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("group deletion previews sharing impact, cancels safely and recovers a lost response", async (t) => {
  const origin = "http://127.0.0.1:18850";
  const f = await circleFixture(t, { runtime: true, origin });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const { group, sources } = await manyGroupShares(f, 1);
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang, "owner");
    const page = await context.newPage();
    await page.goto(origin + "/#/circle?tab=groups");
    const card = page.locator("tbody tr").filter({
      has: page.getByRole("heading", { name: group.name, exact: true }),
    });
    const label = en ? "Delete group" : "删除分组";
    await activateWithKeyboard(
      card.getByRole("button", {
        name: en ? `More actions for ${group.name}` : `${group.name}的更多操作`,
        exact: true,
      }),
    );
    await activateWithKeyboard(
      page.getByRole("menuitem", { name: label, exact: true }),
    );
    const dialog = page.getByRole("dialog", { name: label, exact: true });
    const confirm = dialog.getByRole("button", { name: label, exact: true });
    await dialog.getByRole("heading", { name: sources[0].name }).waitFor();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `group-delete-${lang}.png`,
        ),
        animations: "disabled",
      });
    await activateWithKeyboard(
      dialog.getByRole("button", { name: en ? "Cancel" : "取消", exact: true }),
    );
    assert.equal(
      (await f.request("/sources/" + sources[0].id, "bob")).status,
      200,
    );
    await activateWithKeyboard(
      card.getByRole("button", {
        name: en ? `More actions for ${group.name}` : `${group.name}的更多操作`,
        exact: true,
      }),
    );
    await activateWithKeyboard(
      page.getByRole("menuitem", { name: label, exact: true }),
    );
    await dialog.getByRole("heading", { name: sources[0].name }).waitFor();
    let attempts = 0;
    await page.route(
      origin + "/api/v1/groups/" + group.id,
      async (route: any) => {
        if (route.request().method() !== "DELETE") return route.fallback();
        attempts++;
        if (attempts > 1) return route.fallback();
        const response = await f.request(
          "/groups/" + group.id,
          "owner",
          "DELETE",
          route.request().postDataJSON(),
          { "If-Match": '"2"' },
        );
        assert.equal(response.status, 200);
        await route.abort("failed");
      },
    );
    await activateWithKeyboard(confirm);
    await dialog.getByRole("alert").waitFor();
    assert.equal(await confirm.isEnabled(), true);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `group-delete-retry-${lang}.png`,
        ),
        animations: "disabled",
      });
    await activateWithKeyboard(confirm);
    await dialog.waitFor({ state: "hidden" });
    assert.equal(attempts, 2);
    assert.equal(
      (await f.request("/sources/" + sources[0].id, "bob")).status,
      404,
    );
    assert.equal(
      (await f.request("/sources/" + sources[0].id, "owner")).status,
      200,
    );
    await page.reload();
    await page
      .getByText(en ? "No groups yet." : "还没有分组。", { exact: true })
      .waitFor();
    await assertAuditSurface(page);
    await context.close();
  }
});
