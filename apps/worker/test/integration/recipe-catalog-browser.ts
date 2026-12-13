import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("asset versions expose fixed subscription bindings, retain navigation and hide stale dependencies on error", async (t) => {
  const origin = "http://127.0.0.1:18878",
    f = await circleFixture(t, { runtime: true, origin });
  const bundle = {
    sdk_version: "1",
    target: "clash-meta",
    payload: {
      kind: "template",
      format: "json",
      source: await readFile(
        new URL(
          "../../../../packages/subscriptions/examples/template.json",
          import.meta.url,
        ),
        "utf8",
      ),
    },
  };
  const asset = await (
    await f.request("/recipes", "alice", "POST", {
      name: "Daily template",
      bundle,
    })
  ).json();
  assert.equal(
    (
      await f.request(
        `/recipes/${asset.id}/versions`,
        "alice",
        "POST",
        bundle,
        { "If-Match": '"1"' },
      )
    ).status,
    201,
  );
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Personal nodes",
      kind: "manual",
      nodes: [
        {
          name: "Tokyo",
          protocol: "ss",
          server: "node.invalid",
          port: 443,
          password: "test-password",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  const subscriptions = [];
  for (const version of [1, 2]) {
    const response = await f.request("/subscriptions", "alice", "POST", {
      name: version === 1 ? "Travel connection" : "Daily connection",
      target: "clash-meta",
      template: { recipe_id: asset.id, version },
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    });
    assert.equal(response.status, 201, await response.clone().text());
    subscriptions.push(await response.json());
  }
  assert.equal(
    (
      await f.request(
        `/subscriptions/${subscriptions[0].id}/status`,
        "alice",
        "PUT",
        { status: "paused" },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const before = (
    await f.db
      .prepare(
        "SELECT id,revision,template_version,status FROM subscriptions ORDER BY id",
      )
      .all()
  ).results;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    const shot = async (name: string) => {
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `${name}-${lang}.png`,
          ),
          fullPage: false,
          animations: "disabled",
        });
    };
    await page.goto(origin + "/#/recipes?kind=template");
    await page
      .getByRole("button", {
        name: en ? "Subscriptions using this asset: 2" : "用于 2 个订阅",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("link", { name: "Travel connection", exact: true })
      .waitFor();
    await dialog
      .getByRole("link", { name: "Daily connection", exact: true })
      .waitFor();
    await dialog.getByText(en ? "Paused" : "已暂停", { exact: true }).waitFor();
    await shot("asset-dependencies");
    let fail = true;
    await context.route(
      origin + `/api/v1/recipes/${asset.id}/dependencies*`,
      async (route: any) => {
        if (fail)
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              error: {
                code: "temporarily_unavailable",
                message: "Unavailable",
                retryable: true,
              },
            }),
          });
        else await route.fallback();
      },
    );
    await dialog
      .getByRole("button", {
        name: en ? "Refresh latest" : "刷新最新记录",
        exact: true,
      })
      .click();
    await dialog
      .getByRole("link", { name: "Travel connection", exact: true })
      .waitFor({ state: "hidden" });
    fail = false;
    await dialog
      .getByRole("button", {
        name: en ? "Check again" : "重新检查",
        exact: true,
      })
      .click();
    await dialog
      .getByRole("link", { name: "Travel connection", exact: true })
      .waitFor();
    await dialog
      .getByRole("button", { name: en ? "Close" : "关闭", exact: true })
      .click();
    await page
      .getByRole("link", { name: "Daily template", exact: true })
      .click();
    await page
      .getByRole("link", { name: en ? "Revision details" : "修订详情", exact: true })
      .click();
    const versions = page.getByRole("region", {
      name: en ? "Saved versions" : "已保存版本",
      exact: true,
    });
    await versions
      .getByRole("link", { name: en ? "Version 1" : "版本 1", exact: true })
      .waitFor();
    await shot("asset-versions");
    const old = versions
      .getByRole("listitem")
      .filter({
        has: page.getByRole("link", {
          name: en ? "Version 1" : "版本 1",
          exact: true,
        }),
      });
    await old
      .getByRole("button", {
        name: en ? "Subscriptions using this asset: 1" : "用于 1 个订阅",
        exact: true,
      })
      .click();
    await dialog
      .getByRole("link", { name: "Travel connection", exact: true })
      .waitFor();
    assert.equal(
      await dialog
        .getByRole("link", { name: "Daily connection", exact: true })
        .count(),
      0,
    );
    await shot("asset-version-dependencies");
    await dialog
      .getByRole("button", { name: en ? "Close" : "关闭", exact: true })
      .click();
    await versions
      .getByRole("link", { name: en ? "Version 1" : "版本 1", exact: true })
      .click();
    await page.waitForURL((url: URL) => url.hash.includes("/versions/1"));
    await page.reload();
    await page
      .getByText(en ? "Currently viewing" : "正在查看", { exact: true })
      .waitFor();
    assert(page.url().includes("tab=versions"));
    assert(page.url().includes("kind=template"));
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await page
      .getByRole("link", {
        name: en ? "Back to list" : "返回列表",
        exact: true,
      })
      .click();
    await page
      .getByRole("link", { name: "Daily template", exact: true })
      .waitFor();
    assert(page.url().includes("kind=template"));
    await context.close();
  }
  assert.deepEqual(
    (
      await f.db
        .prepare(
          "SELECT id,revision,template_version,status FROM subscriptions ORDER BY id",
        )
        .all()
    ).results,
    before,
  );
});
