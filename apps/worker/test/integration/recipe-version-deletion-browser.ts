import {activateWithKeyboard,assertAuditSurface} from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
test("version deletion preserves bound versions, skips gaps and retries lost responses in both languages", async (t) => {
  const origin = "http://127.0.0.1:18883",
    f = await circleFixture(t, { runtime: true, origin }),
    browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      asset = await (
        await f.request("/builtin-recipes/select-all/copies", "alice", "POST", {
          name: "Version lifecycle " + lang,
          version: 1,
        })
      ).json(),
      path = `/recipes/${asset.id}`,
      bundle = (await (await f.request(path + "/versions/1", "alice")).json())
        .bundle;
    for (const revision of [1, 2])
      assert.equal(
        (
          await f.request(path + "/versions", "alice", "POST", bundle, {
            "If-Match": JSON.stringify(String(revision)),
          })
        ).status,
        201,
      );
    const source = await (
      await f.request("/sources", "alice", "POST", {
        name: "Keep source " + lang,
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
    const subscription = await (
      await f.request("/subscriptions", "alice", "POST", {
        name: "Stay on one " + lang,
        target: "clash-meta",
        inputs: [
          { source_id: source.id, required: true, selector: { mode: "all" } },
        ],
        template: { recipe_id: asset.id, version: 1 },
      })
    ).json();
    const link = await (
      await f.request(`/subscriptions/${subscription.id}/link`, "alice")
    ).json();
    await f.request(
      path + "/sharing",
      "alice",
      "PUT",
      { published_version: 2 },
      { "If-Match": '"1"' },
    );
    const context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    const shot = async (label: string) => {
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `asset-version-deletion-${label}-${lang}.png`,
          ),
          fullPage: false,
          animations: "disabled",
        });
    };
    const waitForViewedVersion = async (version: number) => {
      await page.waitForURL((url: URL) => url.hash.includes(`/versions/${version}?`));
      // Each page lists every deletable version. Wait until the navigated page is on screen.
      const row = page.getByRole("listitem").filter({
        has: page.getByRole("link", { name: en ? `Version ${version}` : `版本 ${version}`, exact: true }),
      });
      await row.getByText(en ? "Currently viewing" : "正在查看", { exact: true }).waitFor();
    };
    const open = async (version: number) => {
      await activateWithKeyboard(page
        .getByRole("button", {
          name: en ? `Delete version ${version}` : `删除版本 ${version}`,
          exact: true,
        }));
    };
    const cancel = async () =>
      activateWithKeyboard(page
        .getByRole("alertdialog")
        .getByRole("button", { name: en ? "Cancel" : "取消", exact: true }));
    const confirm = async (name: string) =>
      activateWithKeyboard(page
        .getByRole("alertdialog")
        .getByRole("button", {
          name,
          exact: true,
        }));
    await page.goto(origin + `/#${path}/versions/3?tab=versions`);
    await page
      .getByRole("button", {
        name: en ? "Delete version 3" : "删除版本 3",
        exact: true,
      })
      .waitFor();
    await shot("versions");
    await open(1);
    await page
      .getByRole("alertdialog")
      .getByRole("link", { name: "Stay on one " + lang, exact: true })
      .waitFor();
    assert.equal(
      await page
        .getByRole("alertdialog")
        .getByRole("button", {
          name: en ? "Delete version 1" : "删除版本 1",
          exact: true,
        })
        .isDisabled(),
      true,
    );
    await shot("bound");
    await cancel();
    await open(2);
    await page
      .getByText(
        en
          ? "This version is shared. Stop sharing it or explicitly share another version first."
          : "这个版本正在共享。请先停止共享或明确改为共享其他版本。",
        { exact: true },
      )
      .waitFor();
    await shot("shared");
    await cancel();
    await f.request(
      path + "/sharing",
      "alice",
      "PUT",
      { published_version: null },
      { "If-Match": '"2"' },
    );
    await open(2);
    await page
      .getByText(
        en
          ? "This version has no subscription bindings and is not shared. Confirmation checks it again."
          : "当前版本没有订阅绑定且未共享，确认时将再次检查。",
        { exact: true },
      )
      .waitFor();
    await shot("ready");
    await cancel();
    assert.equal((await f.request(path + "/versions/2", "alice")).status, 200);
    const keys: string[] = [];
    if (en)
      await context.route(
        origin + "/api/v1" + path + "/versions/2",
        async (route: any) => {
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
        },
      );
    await open(2);
    await page
      .getByRole("alertdialog")
      .getByText(
        en
          ? "Delete version 2 and retain other versions."
          : "将删除版本 2，其他版本保留。",
        { exact: true },
      )
      .waitFor();
    await confirm(en ? "Delete version 2" : "删除版本 2");
    if (en) {
      await page
        .getByText(
          "The deletion result is unconfirmed. Confirm again to check the same request without repeating the operation.",
          { exact: true },
        )
        .waitFor();
      await shot("uncertain");
      await confirm("Check again");
      assert.deepEqual(keys, [keys[0], keys[0]]);
    }
    await page.getByRole("alertdialog").waitFor({ state: "hidden" });
    await page
      .getByRole("button", {
        name: en ? "Delete version 2" : "删除版本 2",
        exact: true,
      })
      .waitFor({ state: "hidden" });
    await activateWithKeyboard(page
      .getByRole("link", {
        name: en ? "Previous version" : "上一版本",
        exact: true,
      }));
    await waitForViewedVersion(1);
    await activateWithKeyboard(page
      .getByRole("link", {
        name: en ? "Next version" : "下一版本",
        exact: true,
      }));
    await waitForViewedVersion(3);
    await shot("gap");
    await open(3);
    await page
      .getByRole("alertdialog")
      .getByText(
        en
          ? "Delete version 3 and retain other versions."
          : "将删除版本 3，其他版本保留。",
        { exact: true },
      )
      .waitFor();
    await confirm(en ? "Delete version 3" : "删除版本 3");
    await waitForViewedVersion(1);
    await open(1);
    await page
      .getByText(
        en
          ? "This is the last version. Close this dialog and review the impact of deleting the entire asset in Revision details."
          : "这是最后一个版本。关闭此窗口后，可在“修订详情”检查整个资产的删除影响。",
        { exact: true },
      )
      .waitFor();
    await shot("last");
    await cancel();
    const revision = (
      await (await f.request(path + "/versions/1", "alice")).json()
    ).revision;
    const append = await f.request(
      path + "/versions",
      "alice",
      "POST",
      bundle,
      { "If-Match": JSON.stringify(String(revision)) },
    );
    assert.equal(append.status, 201);
    assert.equal((await append.json()).version, 4);
    await page.reload();
    await activateWithKeyboard(page
      .getByRole("link", {
        name: en ? "Next version" : "下一版本",
        exact: true,
      }));
    await waitForViewedVersion(4);
    await shot("appended");
    await page.goto(origin+`/#/subscriptions/${subscription.id}?tab=advanced`);
    await activateWithKeyboard(page.getByRole("button", {
      name: en ? "Versions and source" : "版本与源码", exact: true,
    }));
    await activateWithKeyboard(page.getByRole("button", {
      name: en ? "Next version" : "下一版本", exact: true,
    }));
    await page.locator(`a[href$="${path}/versions/4"]`).waitFor();
    await shot("binding-gap");
    await activateWithKeyboard(page.getByRole("button", {
      name: en ? "Previous version" : "上一版本", exact: true,
    }));
    await page.locator(`a[href$="${path}/versions/1"]`).waitFor();
    assert.equal(
      (
        await (
          await f.request(`/subscriptions/${subscription.id}`, "alice")
        ).json()
      ).template.version,
      1,
    );
    assert.equal(
      (await f.dispatch(link.url, { method: "GET", headers: {} })).status,
      200,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await assertAuditSurface(page);await context.close();
  }
});
