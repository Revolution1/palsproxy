import { activateWithKeyboard, assertAuditSurface, launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";


test("unified sharing previews before saving, keeps policy conflict drafts, and revokes a member through usage on desktop Chinese / mobile English", async (t) => {
  const origin = "http://127.0.0.1:18796",
    f = await circleFixture(t, { runtime: true, origin, ipMode: "local" }),
    browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const created = await f.request("/sources", "alice", "POST", {
      name: "Sharing browser " + lang,
      kind: "manual",
      nodes: [
        {
          name: "Synthetic sharing node",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          password: "synthetic-sharing-browser-" + lang,
          cipher: "aes-128-gcm",
        },
      ],
    });
    assert.equal(created.status, 201);
    const s = await created.json(),
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors: string[] = [],
      writes: string[] = [];
    page.on("pageerror", (e: Error) => errors.push(e.message));
    page.on("request", (r: any) => {
      if (r.method() === "PUT" && r.url().endsWith("/sharing"))
        writes.push(r.url());
    });
    await page.goto(`${origin}/#/sources/${s.id}?tab=sharing`);
    const scope = page.getByRole("combobox", {
      name: en ? "Sharing" : "分享范围",
      exact: true,
    });
    await activateWithKeyboard(scope);
    await activateWithKeyboard(
      page.getByRole("option", {
        name: en ? "Entire circle" : "整个朋友圈",
        exact: true,
      }),
    );
    const audience = page.locator('section[aria-live="polite"]').filter({hasText:en?"Sharing after you save":"保存后的分享范围"});
    await audience.getByText(/bob/).waitFor();
    assert.equal(writes.length,0);
    await activateWithKeyboard(
      page.getByRole("button", {
        name: en
          ? "Advanced: IP and account budgets"
          : "高级：IP 限制与账户名额",
        exact: true,
      }),
    );
    await activateWithKeyboard(
      page.getByRole("checkbox", {
        name: en ? "Limit subscription download IPs" : "启用订阅下载 IP 限制",
        exact: true,
      }),
      "Space",
    );
    const limit = page.getByRole("spinbutton", {
      name: en ? "Maximum distinct download IPs" : "最多不同下载 IP 数",
      exact: true,
    });
    await limit.fill("0");
    await activateWithKeyboard(
      page.getByRole("button", {
        name: en
          ? "Advanced: IP and account budgets"
          : "高级：IP 限制与账户名额",
        exact: true,
      }),
    );
    const preview = page.getByRole("button", {
      name: en ? "Preview sharing changes" : "预览分享变化",
      exact: true,
    });
    await activateWithKeyboard(preview);
    await limit.waitFor();
    assert.equal(await limit.inputValue(), "0");
    await page
      .getByText(
        en
          ? "Check this field's format or allowed range."
          : "请检查此字段的格式或允许范围。",
        { exact: true },
      )
      .waitFor();
    assert.equal(writes.length, 0);
    await limit.fill("5");
    await activateWithKeyboard(preview);
    const review = page.getByRole("region", {
      name: en ? "Review sharing and limits" : "确认分享与限制",
      exact: true,
    });
    await review.waitFor();
    assert.equal(writes.length, 0);
    assert.equal(
      (await (await f.request(`/sources/${s.id}`, "alice")).json()).sharing
        .visibility,
      "private",
    );
    await activateWithKeyboard(
      review.getByRole("button", {
        name: en ? "Keep editing" : "继续编辑",
        exact: true,
      }),
    );
    assert.equal(await review.count(), 0);
    assert.equal(writes.length, 0);
    await activateWithKeyboard(preview);
    await review.waitFor();
    if (process.env.PALSPROXY_SCREENSHOT_DIR) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-sharing-${lang}.png`,
        ),
        fullPage: true,
      });
    }
    await activateWithKeyboard(
      review.getByRole("button", {
        name: en ? "Save sharing settings" : "保存分享设置",
        exact: true,
      }),
    );
    await review.waitFor({ state: "hidden" });
    assert.equal(writes.length, 1);
    await limit.fill("4");
    const policy = await (
      await f.request(`/sources/${s.id}/distribution`, "alice")
    ).json();
    const update = await f.request(
      `/sources/${s.id}/distribution`,
      "alice",
      "PUT",
      { enabled: true, max_unique_ips: 3, window_seconds: 21600 },
      { "If-Match": `"${policy.revision}"` },
    );
    assert.equal(update.status, 200);
    let releasePolicy!: () => void;
    const policyGate = new Promise<void>((resolve) => {
      releasePolicy = resolve;
    });
    t.after(() => releasePolicy());
    const policyURL = `**/api/v1/sources/${s.id}/distribution`;
    await page.route(policyURL, async (route: any) => {
      if (route.request().method() === "GET") await policyGate;
      await route.fallback();
    });
    const refreshingPolicy = page.waitForRequest(
      (request: any) =>
        request.method() === "GET" &&
        new URL(request.url()).pathname ===
          `/api/v1/sources/${s.id}/distribution`,
    );
    await activateWithKeyboard(preview);
    await page
      .getByText(
        en
          ? "This resource changed. Your draft is preserved."
          : "资源已有更新，草稿已保留",
        { exact: true },
      )
      .waitFor();
    assert.equal(await limit.inputValue(), "4");
    await refreshingPolicy;
    assert.equal(
      await page
        .getByRole("button", {
          name: en ? "Review and keep draft" : "检查后保留草稿",
          exact: true,
        })
        .isDisabled(),
      true,
    );
    assert.equal(await preview.isDisabled(), true);
    releasePolicy();
    await activateWithKeyboard(
      page.getByRole("button", {
        name: en ? "Review and keep draft" : "检查后保留草稿",
        exact: true,
      }),
    );
    await activateWithKeyboard(
      page.getByRole("alertdialog").getByRole("button", {
        name: en ? "Review and keep draft" : "检查后保留草稿",
        exact: true,
      }),
    );
    await activateWithKeyboard(preview);
    await review.waitFor();
    await activateWithKeyboard(
      review.getByRole("button", {
        name: en ? "Save sharing settings" : "保存分享设置",
        exact: true,
      }),
    );
    await review.waitFor({ state: "hidden" });
    assert.equal(
      (await (await f.request(`/sources/${s.id}/distribution`, "alice")).json())
        .max_unique_ips,
      4,
    );
    const group = await (
      await f.request("/groups", "alice", "POST", {
        name: "Sharing group " + lang,
      })
    ).json();
    assert.equal(
      (
        await f.request(
          `/groups/${group.id}/members`,
          "alice",
          "PUT",
          { member_ids: [f.ids.owner, f.ids.bob] },
          { "If-Match": '"1"' },
        )
      ).status,
      200,
    );
    await activateWithKeyboard(scope);
    await activateWithKeyboard(
      page.getByRole("option", {
        name: en ? "Selected groups" : "指定分组",
        exact: true,
      }),
    );
    await page
      .getByRole("checkbox", { name: new RegExp("Sharing group " + lang) })
      .check();
    await page
      .getByRole("tab", { name: en ? "Usage" : "使用情况", exact: true })
      .focus();
    assert.equal(await page.getByRole("alertdialog").count(), 0);
    assert(new URL(page.url()).hash.includes("tab=sharing"));
    await activateWithKeyboard(
      page.getByRole("tab", { name: en ? "Usage" : "使用情况", exact: true }),
    );
    await activateWithKeyboard(
      page.getByRole("alertdialog").getByRole("button", {
        name: en ? "Keep editing" : "继续编辑",
        exact: true,
      }),
    );
    // The write receipt allows leaving the form while its source read is still in flight.
    let releaseRead!: () => void;
    const readGate = new Promise<void>((resolve) => { releaseRead = resolve; });
    const sourceRead = origin + "/api/v1/sources/" + s.id;
    await page.route(sourceRead, async (route: any) => {
      if (route.request().method() === "GET") await readGate;
      return route.fallback();
    });
    const scopeSaved = page.waitForResponse(
      (r: any) => r.request().method() === "PUT" && r.url().endsWith("/sharing"),
    );
    await activateWithKeyboard(
      page.getByRole("button", {
        name: en ? "Save sharing settings" : "保存分享设置",
        exact: true,
      }),
    );
    assert.equal((await scopeSaved).status(), 200);
    assert.equal(await review.count(), 0);
    assert.equal(writes.length, 3);
    assert.equal(
      (
        await f.request(
          `/groups/${group.id}/members`,
          "alice",
          "PUT",
          { member_ids: [f.ids.owner, f.ids.bob, f.ids.admin] },
          { "If-Match": '"2"' },
        )
      ).status,
      200,
    );
    try {
      await page.getByText(en ? "Saved" : "已保存", { exact: true }).first().waitFor();
      await activateWithKeyboard(
        page.getByRole("tab", { name: en ? "Usage" : "使用情况", exact: true }),
      );
      await page
        .getByRole("tab", { name: en ? "Usage" : "使用情况", exact: true })
        .and(page.locator('[aria-selected="true"]'))
        .waitFor();
      assert.equal(await page.getByRole("alertdialog").count(), 0);
    } finally {
      releaseRead();
      await page.unroute(sourceRead);
    }
    await activateWithKeyboard(
      page.getByRole("tab", {
        name: en ? "Sharing and limits" : "分享与限制",
        exact: true,
      }),
    );
    await page.getByRole("checkbox", {
      name: `Sharing group ${lang} (3)`,
      exact: true,
    }).waitFor();
    assert.equal((await f.request(`/sources/${s.id}`, "admin")).status, 200);
    const createdSub = await f.request("/subscriptions", "bob", "POST", {
      name: "Private member subscription",
      target: "clash-meta",
      inputs: [{ source_id: s.id, required: true, selector: { mode: "all" } }],
    });
    assert.equal(createdSub.status, 201);
    const sub = await createdSub.json(),
      link = await (
        await f.request(`/subscriptions/${sub.id}/link`, "bob")
      ).json(),
      download = new URL(link.url).pathname.replace("/api/v1", "");
    assert.equal((await f.request(download, "none")).status, 200);
    await activateWithKeyboard(
      page.getByRole("tab", { name: en ? "Usage" : "使用情况", exact: true }),
    );
    const row = page
      .getByRole("row")
      .filter({ has: page.getByRole("cell", { name: /\bbob\b/ }) });
    const stop = row.getByRole("button", {
      name: en ? "Stop sharing with member" : "停止向此人分享",
      exact: true,
    });
    await activateWithKeyboard(stop);
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("region").waitFor();
    assert.equal(writes.length, 3);
    assert.ok(
      !(await dialog.innerText()).includes("Private member subscription"),
    );
    await activateWithKeyboard(
      dialog.getByRole("button", {
        name: en ? "Keep editing" : "继续编辑",
        exact: true,
      }),
    );
    assert.equal(writes.length, 3);
    await activateWithKeyboard(stop);
    await dialog.getByRole("region").waitFor();
    await activateWithKeyboard(
      dialog.getByRole("button", {
        name: en ? "Save sharing settings" : "保存分享设置",
        exact: true,
      }),
    );
    await dialog.waitFor({ state: "hidden" });
    await row
      .getByRole("cell", {
        name: new RegExp(
          en ? "Unauthorized or source unavailable" : "无权限或来源不可用",
        ),
      })
      .waitFor();
    assert.equal(writes.length, 4);
    assert.equal((await f.request(`/sources/${s.id}`, "bob")).status, 404);
    assert.equal(
      (
        await f.request(download, "none", "GET", undefined, {
          "If-None-Match": "*",
        })
      ).status,
      409,
    );
    assert.equal((await f.request(`/sources/${s.id}`, "owner")).status, 200);
    assert.equal((await f.request(`/sources/${s.id}`, "admin")).status, 200);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-sharing-usage-${lang}.png`,
        ),
        fullPage: false,
      });
    assert.deepEqual(errors, []);
    await assertAuditSurface(page);
    await context.close();
  }
});
