import {activateWithKeyboard,assertAuditSurface} from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
test("asset deletion explains bindings, cancels safely and recovers conflicts or lost responses in both languages", async (t) => {
  const origin = "http://127.0.0.1:18882",
    f = await circleFixture(t, { runtime: true, origin }),
    browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      asset = await (
        await f.request("/builtin-recipes/select-all/copies", "alice", "POST", {
          name: "Delete example " + lang,
          version: 1,
        })
      ).json(),
      path = `/recipes/${asset.id}`;
    const source = await (
      await f.request("/sources", "alice", "POST", {
        name: "Retained source " + lang,
        kind: "manual",
        nodes: [
          {
            name: "Node",
            protocol: "ss",
            server: "test.invalid",
            port: 443,
            cipher: "aes-128-gcm",
            password: "synthetic",
          },
        ],
      })
    ).json();
    const input = {
      name: "Retained subscription " + lang,
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
      template: { recipe_id: asset.id, version: 1 },
    };
    const sub = await (
        await f.request("/subscriptions", "alice", "POST", input)
      ).json(),
      link = await (
        await f.request(`/subscriptions/${sub.id}/link`, "alice")
      ).json();
    const context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    const shot = async (label: string) => {
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `asset-deletion-${label}-${lang}.png`,
          ),
          fullPage: false,
          animations: "disabled",
        });
    };
    if (en) await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(origin + "/#/recipes");
    await page.getByRole("heading", { name: en ? "My templates" : "我的模板", exact: true }).waitFor();
    const trigger = page.getByRole("button", {
      name: en ? `Delete plan “Delete example ${lang}”` : `删除方案「Delete example ${lang}」`,
      exact: true,
    });
    await trigger.waitFor();
    await shot("list");
    await activateWithKeyboard(trigger);
    let dialog = page.getByRole("alertdialog");
    await dialog
      .getByText(
        en
          ? "Subscriptions still use this plan, including paused subscriptions. Replace or remove those bindings before deleting."
          : "仍有订阅使用此方案（包括暂停的订阅）。先到这些订阅更换或移除绑定，再回来删除。",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      await dialog
        .getByRole("button", {
          name: en ? "Delete plan and all versions" : "删除方案及全部版本",
          exact: true,
        })
        .isDisabled(),
      true,
    );
    await shot("blocked");
    await dialog
      .getByRole("link", { name: "Retained subscription " + lang, exact: true })
      .waitFor();
    await shot("dependencies");
    await activateWithKeyboard(dialog
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true }));
    assert.equal((await f.request(path + "/versions/1", "alice")).status, 200);
    const unbind = await f.request(
      `/subscriptions/${sub.id}`,
      "alice",
      "PUT",
      { ...input, template: null },
      { "If-Match": '"1"' },
    );
    assert.equal(unbind.status, 200, await unbind.clone().text());
    await activateWithKeyboard(trigger);
    dialog = page.getByRole("alertdialog");
    await dialog
      .getByText(
        en
          ? "No subscriptions currently bind this asset and it is not shared. Confirmation checks again for concurrent changes."
          : "当前没有订阅绑定且未共享。确认时将再次检查，防止并发使用。",
        { exact: true },
      )
      .waitFor();
    await shot("ready");
    if (!en) {
      const original = await (
        await f.request(path + "/versions/1", "alice")
      ).json();
      assert.equal(
        (
          await f.request(
            path + "/versions",
            "alice",
            "POST",
            original.bundle,
            { "If-Match": '"1"' },
          )
        ).status,
        201,
      );
      await activateWithKeyboard(dialog
        .getByRole("button", { name: "删除方案及全部版本", exact: true }));
      await dialog.locator('[data-slot="field-error"]').waitFor();
      assert.equal(
        await dialog
          .getByRole("button", { name: "删除方案及全部版本", exact: true })
          .isDisabled(),
        true,
      );
      await shot("conflict");
      await activateWithKeyboard(dialog
        .getByRole("button", { name: "重新检查", exact: true }));
      await dialog
        .getByText("将删除 2 个固定版本。", { exact: true })
        .waitFor();
    }
    const keys: string[] = [];
    if (en)
      await context.route(origin + "/api/v1" + path, async (route: any) => {
        const req = route.request();
        if (req.method() !== "DELETE") return route.fallback();
        keys.push((await req.allHeaders())["idempotency-key"]);
        if (keys.length === 1) {
          const result = await f.dispatch(req.url(), {
            method: "DELETE",
            headers: await req.allHeaders(),
            body: req.postData(),
          });
          assert.equal(result.status, 200);
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              error: {
                code: "internal_error",
                message: "Lost response",
                retryable: true,
              },
            }),
          });
        } else await route.fallback();
      });
    await activateWithKeyboard(dialog
      .getByRole("button", {
        name: en ? "Delete plan and all versions" : "删除方案及全部版本",
        exact: true,
      }));
    if (en) {
      await dialog
        .getByText(
          "The deletion result is unconfirmed. Confirm again to check the same request without repeating the operation.",
          { exact: true },
        )
        .waitFor();
      await shot("uncertain");
      await activateWithKeyboard(dialog
        .getByRole("button", { name: "Check again", exact: true }));
      assert.equal(keys.length, 2);
      assert.equal(keys[0], keys[1]);
    }
    await trigger.waitFor({state:"hidden"});
    await page.getByText(en ? "You have no templates in this category yet." : "你在这个分类下还没有模板。", {exact:true}).waitFor();
    assert.equal(new URL(page.url()).hash, "#/recipes");
    assert.equal((await f.request(path + "/versions/1", "alice")).status, 404);
    assert.equal(
      (await f.request(`/sources/${source.id}`, "alice")).status,
      200,
    );
    assert.equal(
      (await f.dispatch(link.url, { method: "GET", headers: {} })).status,
      200,
    );
    assert.equal(
      await f.db
        .prepare(
          "SELECT COUNT(*) n FROM audit_events WHERE action='recipe.deleted' AND resource_id=?",
        )
        .bind(asset.id)
        .first("n"),
      1,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    const script = await f.request("/builtin-recipes/name-filter/copies", "alice", "POST", {
      name: "My script", version: 1,
    });
    assert.equal(script.status, 201);
    const scriptId = (await script.json()).id;
    await page.goto(origin + "/#/recipes?kind=script");
    const removeScript = page.getByRole("button", {
      name: en ? "Delete plan “My script”" : "删除方案「My script」", exact: true,
    });
    await activateWithKeyboard(removeScript);
    await page.getByRole("alertdialog").getByRole("button", {
      name: en ? "Delete plan and all versions" : "删除方案及全部版本", exact: true,
    }).click();
    await removeScript.waitFor({ state: "hidden" });
    assert.equal(new URL(page.url()).hash, "#/recipes?kind=script");
    assert.equal((await f.request(`/recipes/${scriptId}/versions/1`, "alice")).status, 404);
    await assertAuditSurface(page);
    await context.close();
  }
});
