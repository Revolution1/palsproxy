import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("ordinary sharer browses all recipients, retries the failed page and refreshes external sharing changes", async (t) => {
  const origin = "http://127.0.0.1:18856";
  const f = await circleFixture(t, { runtime: true, origin });
  const response = await f.request("/sources", "alice", "POST", {
    name: "Travel sharing",
    kind: "manual",
    sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
    nodes: [
      {
        name: "Travel",
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic-state-check",
      },
    ],
  });
  assert.equal(response.status, 201);
  const source = await response.json();
  const ids: string[] = [];
  const recordedAt = Math.floor(Date.now() / 1000) - 60;
  for (let i = 1; i <= 51; i++) {
    const id = `10000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    ids.push(id);
    await f.db
      .prepare(
        "INSERT INTO members(id,normalized_email,display_name,role,status,created_at) VALUES(?,?,?,'member','active',?)",
      )
      .bind(
        id,
        `recipient${i}@example.invalid`,
        `Recipient ${String(i).padStart(2, "0")}`,
        new Date().toISOString(),
      )
      .run();
    await f.db
      .prepare(
        "INSERT INTO source_usage_summaries(source_id,member_id,first_distributed_at,last_distributed_at,distribution_count) VALUES(?,?,?,?,1)",
      )
      .bind(source.id, id, recordedAt, recordedAt + i)
      .run();
  }
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang, "alice");
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(origin + "/#/circle?tab=shares");
    const card = page.locator("article").filter({
      has: page.getByRole("heading", { name: source.name, exact: true }),
    });
    await card
      .getByRole("button", {
        name: en ? "Member usage" : "成员使用明细",
        exact: true,
      })
      .click();
    const usageDrawer = page.getByRole("dialog",{name:en?"Member usage":"成员使用明细",exact:true});
    const member = (name: string) =>
      usageDrawer.getByRole("button", { name, exact: true });
    await member("Recipient 01").waitFor();
    assert.equal(await usageDrawer.locator("tbody tr").count(), 50);
    const failedCursors: string[] = [];
    const usagePath = origin + `/api/v1/sources/${source.id}/usage*`;
    await page.route(usagePath, async (route: any) => {
      const cursor = new URL(route.request().url()).searchParams.get("cursor");
      if (cursor) {
        failedCursors.push(cursor);
        return route.abort("failed");
      }
      return route.fallback();
    });
    await usageDrawer
      .getByRole("button", { name: en ? "Next page" : "下一页", exact: true })
      .click();
    await usageDrawer.getByRole("alert").waitFor();
    assert.ok(failedCursors.length > 0);
    assert.ok(failedCursors.every((value) => value === ids[49]));
    await page.unroute(usagePath);
    await usageDrawer
      .getByRole("button", {
        name: en ? "Check again" : "重新检查",
        exact: true,
      })
      .click();
    await member("Recipient 51").waitFor();
    assert.equal(await usageDrawer.locator("tbody tr").count(), 1);
    await f.db
      .prepare(
        "DELETE FROM source_usage_summaries WHERE source_id=? AND member_id=?",
      )
      .bind(source.id, ids[50])
      .run();
    await usageDrawer
      .getByRole("button", {
        name: en ? "Refresh usage" : "刷新使用情况",
        exact: true,
      })
      .click();
    await usageDrawer
      .getByText(en ? "No records on this page" : "此页暂无记录", {
        exact: true,
      })
      .waitFor();
    if (process.env.PALSPROXY_SCREENSHOT_DIR) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `my-shares-empty-page-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    }
    await usageDrawer
      .getByRole("button", {
        name: en ? "First page" : "回到第一页",
        exact: true,
      })
      .click();
    await member("Recipient 01").waitFor();
    const proposal = {
      sharing: { visibility: "private", groups: [], excluded_member_ids: [] },
      distribution: null,
    };
    const preview = await (
      await f.request(
        `/sources/${source.id}/sharing/preview`,
        "alice",
        "POST",
        proposal,
      )
    ).json();
    assert.equal(
      (
        await f.request(
          `/sources/${source.id}/sharing`,
          "alice",
          "PUT",
          { ...proposal, preview_token: preview.preview_token },
          { "If-Match": `"${preview.revision}"` },
        )
      ).status,
      200,
    );
    await usageDrawer
      .getByRole("button", {
        name: en ? "Refresh usage" : "刷新使用情况",
        exact: true,
      })
      .click();
    await usageDrawer.waitFor({ state: "hidden" });
    await card.waitFor({state:"hidden"});
    await context.close();
    const restore = {
      sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
      distribution: null,
    };
    const restorePreview = await (
      await f.request(
        `/sources/${source.id}/sharing/preview`,
        "alice",
        "POST",
        restore,
      )
    ).json();
    assert.equal(
      (
        await f.request(
          `/sources/${source.id}/sharing`,
          "alice",
          "PUT",
          { ...restore, preview_token: restorePreview.preview_token },
          { "If-Match": `"${restorePreview.revision}"` },
        )
      ).status,
      200,
    );
    await f.db
      .prepare(
        "INSERT INTO source_usage_summaries(source_id,member_id,first_distributed_at,last_distributed_at,distribution_count) VALUES(?,?,?,?,1)",
      )
      .bind(source.id, ids[50], recordedAt, recordedAt + 51)
      .run();
  }
});

test("shared source pagination survives reload and stop-sharing on the final page has a first-page recovery", async (t) => {
  const { manyGroupShares } = await import("../fixtures/group-impact-many.ts");
  const origin = "http://127.0.0.1:18857";
  const f = await circleFixture(t, { runtime: true, origin });
  const { sources } = await manyGroupShares(f, 51);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await spaContext(browser, f, origin, "en", "owner");
  const page = await context.newPage();
  await page.goto(origin + "/#/circle?tab=shares");
  await page
    .getByRole("heading", { name: sources[0].name, exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await page
    .getByRole("heading", { name: sources[50].name, exact: true })
    .waitFor();
  assert.ok(page.url().includes("shares_cursor="));
  await page.reload();
  await page
    .getByRole("heading", { name: sources[50].name, exact: true })
    .waitFor();
  assert.equal(await page.locator("article").count(), 1);
  await page.getByRole("button", { name: "Stop sharing", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Save sharing settings", exact: true })
    .click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page
    .getByRole("heading", { name: sources[50].name, exact: true })
    .waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "First page", exact: true }).click();
  await page
    .getByRole("heading", { name: sources[0].name, exact: true })
    .waitFor();
  assert.equal(page.url().includes("shares_cursor="), false);
  assert.equal(await page.locator("article").count(), 50);
  await context.close();
});
