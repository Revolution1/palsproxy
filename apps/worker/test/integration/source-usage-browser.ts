import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("usage shows distinct empty/bound/distributed states, group routes and honest full-window restrictions in Chinese desktop and English mobile", async (t) => {
  const origin = "http://127.0.0.1:18802",
    f = await circleFixture(t, { runtime: true, origin, ipMode: "local" }),
    browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      created = await f.request("/sources", "alice", "POST", {
        name: "Usage detail " + lang,
        kind: "manual",
        nodes: [
          {
            name: "Synthetic usage node",
            protocol: "ss",
            server: "edge.example.invalid",
            port: 443,
            cipher: "aes-128-gcm",
            password: "synthetic-usage-browser-" + lang,
          },
        ],
      });
    assert.equal(created.status, 201);
    const source = await created.json(),
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors: string[] = [];
    let writes = 0;
    page.on("pageerror", (e: Error) => errors.push(e.message));
    page.on("request", (r: any) => {
      if (r.url().includes("/api/v1/") && r.method() !== "GET") writes++;
    });
    await page.goto(`${origin}/#/sources/${source.id}?tab=usage`);
    await page
      .getByRole("heading", {
        name: en
          ? "This source is not shared with friends"
          : "此来源尚未向朋友分享",
        exact: true,
      })
      .waitFor();
    assert.equal(
      await page
        .getByRole("tab", { name: en ? "Usage" : "使用情况", exact: true })
        .evaluate((el: HTMLElement) => {
          const r = el.getBoundingClientRect();
          return r.left >= 0 && r.right <= innerWidth;
        }),
      true,
    );
    const group = await (
      await f.request("/groups", "alice", "POST", {
        name: "Usage friends " + lang,
      })
    ).json();
    await f.request(
      `/groups/${group.id}/members`,
      "alice",
      "PUT",
      { member_ids: [f.ids.bob] },
      { "If-Match": '"1"' },
    );
    const current = await (
      await f.request(`/sources/${source.id}`, "alice")
    ).json();
    assert.equal(
      (
        await f.request(
          `/sources/${source.id}`,
          "alice",
          "PATCH",
          {
            name: current.name,
            record: current.record,
            status: current.status,
            sharing: {
              visibility: "groups",
              groups: [{ id: group.id }],
              excluded_member_ids: [],
            },
          },
          { "If-Match": `"${current.revision}"` },
        )
      ).status,
      200,
    );
    const refresh = page.getByRole("button", {
      name: en ? "Refresh usage" : "刷新使用情况",
      exact: true,
    });
    await refresh.click();
    await page
      .getByRole("heading", {
        name: en
          ? "No member references or distribution records yet"
          : "尚无成员绑定或分发记录",
        exact: true,
      })
      .waitFor();
    const made = await f.request("/subscriptions", "bob", "POST", {
      name: "Private subscription hidden in usage",
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    });
    assert.equal(made.status, 201);
    const sub = await made.json();
    await refresh.click();
    await page
      .getByText(
        en
          ? "Subscriptions are bound, with no distribution records"
          : "已有订阅绑定，尚无分发记录",
        { exact: true },
      )
      .waitFor();
    const row = page
      .getByRole("row")
      .filter({ has: page.getByRole("cell", { name: /\bbob\b/ }) });
    await row.getByText("Usage friends " + lang, { exact: true }).waitFor();
    await page
      .locator('[data-slot="badge"]')
      .filter({ hasText: en ? "Selected groups" : "指定分组" })
      .first()
      .waitFor();
    await row
      .getByText(en ? "No download record" : "暂无获取记录", { exact: true })
      .waitFor();
    const policy = await (
      await f.request(`/sources/${source.id}/distribution`, "alice")
    ).json();
    assert.equal(
      (
        await f.request(
          `/sources/${source.id}/distribution`,
          "alice",
          "PUT",
          { enabled: true, max_unique_ips: 1, window_seconds: 21600 },
          { "If-Match": `"${policy.revision}"` },
        )
      ).status,
      200,
    );
    const link = await (
        await f.request(`/subscriptions/${sub.id}/link`, "bob")
      ).json(),
      path = new URL(link.url).pathname.replace("/api/v1", "");
    assert.equal((await f.request(path, "none")).status, 200);
    await refresh.click();
    await page
      .getByText(en ? "New IP budget full" : "新 IP 名额已满", { exact: true })
      .waitFor();
    await row
      .getByText(en ? "Recorded distributions: 1" : "记录分发 1 次", {
        exact: true,
      })
      .waitFor();
    await row
      .getByText(
        en
          ? "The new IP budget is full. Existing IPs may refresh; the outcome for an individual request is unknown."
          : "当前新 IP 名额已满；已有 IP 仍可刷新，个人请求是否受限未知。",
        { exact: true },
      )
      .waitFor();
    assert.equal(writes, 0);
    assert.ok(
      !(await page.locator("main").innerText()).includes(
        "Private subscription hidden in usage",
      ),
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-usage-${lang}.png`,
        ),
        fullPage: true,
      });
    }
    // A global full window still permits the same admitted IP; it is not a per-person block.
    await f.db
      .prepare(
        "UPDATE source_limit_index SET identity_version=1 WHERE source_id=?",
      )
      .bind(source.id)
      .run();
    await refresh.click();
    await page
      .getByText(
        en
          ? "Known window IPs: 1 (index pending; counts may be incomplete)"
          : "已知窗口 IP：1（索引未就绪，统计可能不完整）",
        { exact: true },
      )
      .waitFor();
    await f.db
      .prepare(
        "UPDATE source_limit_index SET identity_version=2 WHERE source_id=?",
      )
      .bind(source.id)
      .run();
    assert.equal((await f.request(path, "none")).status, 200);
    const impact = await (
      await f.request(`/sources/${source.id}/impact`, "alice")
    ).json();
    assert.equal(
      (
        await f.request(
          `/sources/${source.id}/lifecycle`,
          "alice",
          "PUT",
          { action: "pause_distribution", impact_token: impact.impact_token },
          { "If-Match": `"${impact.revision}"` },
        )
      ).status,
      200,
    );
    await refresh.click();
    await row
      .getByText(
        en
          ? "Source distribution is paused; sharing settings are retained."
          : "来源已暂停分发；已有分享范围保留。",
        { exact: true },
      )
      .waitFor();
    // The owner can stop sharing even while delivery is paused, without resuming it.
    await row
      .getByRole("button", {
        name: en ? "Stop sharing with member" : "停止向此人分享",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("region").waitFor();
    await dialog
      .getByRole("button", {
        name: en ? "Save sharing settings" : "保存分享设置",
        exact: true,
      })
      .click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(writes, 2); // Read-only POST preview plus one explicit PUT save.
    const after = await (
      await f.request(`/sources/${source.id}`, "alice")
    ).json();
    assert.equal(after.distribution_paused, true);
    assert.ok(after.sharing.excluded_member_ids.includes(f.ids.bob));
    await row.getByText(en ? "Excluded" : "已排除", { exact: true }).waitFor();
    await row
      .getByRole("button", {
        name: en ? "Stop sharing with member" : "停止向此人分享",
        exact: true,
      })
      .waitFor({ state: "hidden" });
    assert.equal(
      await row
        .getByRole("button", {
          name: en ? "Stop sharing with member" : "停止向此人分享",
          exact: true,
        })
        .count(),
      0,
    );
    assert.equal((await f.request(path, "none")).status, 409);
    await page.goto(`${origin}/#/circle?tab=shares`);
    const share = page.locator("article").filter({
      has: page.getByRole("heading", { name: source.name, exact: true }),
    });
    const toggle = share.getByRole("button",{name: en ? "Member usage" : "成员使用明细",exact:true});
    await toggle.click();
    const memberUsage = page.getByRole("dialog", {name:en?"Member usage":"成员使用明细",exact:true});
    await memberUsage.getByRole("cell", { name: /\bbob\b/ }).waitFor();
    await memberUsage.getByText(source.name,{exact:true}).waitFor();
    await page.waitForFunction(() => {
      const drawer = document.querySelector('[data-slot="sheet-content"]');
      return drawer && getComputedStyle(drawer).transform === "none";
    });
    assert.equal(
      await memberUsage
        .getByRole("button", {
          name: en ? "Stop sharing with member" : "停止向此人分享",
          exact: true,
        })
        .count(),
      0,
    );
    assert.equal(
      await memberUsage.evaluate((element: HTMLElement) => {
        const rect = element.getBoundingClientRect();
        return (
          rect.left >= 0 &&
          rect.right <= innerWidth &&
          element.scrollWidth <= element.clientWidth
        );
      }),
      true,
    );
    await page.mouse.move(0, 0);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-usage-shares-${lang}.png`,
        ),
        fullPage: false,
      });
    assert.deepEqual(errors, []);
    await context.close();
  }
});
