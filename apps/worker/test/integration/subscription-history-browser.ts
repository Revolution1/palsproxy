import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("history tab shows real saved records, survives refresh and explains migration in both languages", async (t) => {
  const origin = "http://127.0.0.1:18873",
    f = await circleFixture(t, { runtime: true, origin });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "My source",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          password: "synthetic",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  const input = {
    name: "Daily connection",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  };
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", input)
  ).json();
  const oldCost = { monthly_cost: 0, currency: "USD", monthly_traffic_gb: 150, notes: "Previously recorded plan" };
  await f.db.prepare("UPDATE subscriptions SET record=? WHERE id=?")
    .bind(JSON.stringify(oldCost), sub.id).run();
  await f.db
    .prepare("DELETE FROM subscription_history WHERE subscription_id=?")
    .bind(sub.id)
    .run();
  assert.equal(
    (
      await f.request(`/subscriptions/${sub.id}`, "alice", "PUT", input, {
        "If-Match": '"1"',
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await f.request(
        `/subscriptions/${sub.id}`,
        "alice",
        "PUT",
        {
          ...input,
          inputs: [{ ...input.inputs[0], source_id: crypto.randomUUID() }],
        },
        { "If-Match": '"2"' },
      )
    ).status,
    409,
  );
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    await page.goto(origin + `/#/subscriptions/${sub.id}`);
    await page
      .getByRole("button", {
        name: en ? "History and troubleshooting" : "更新记录与故障排查",
        exact: true,
      })
      .click();
    const tab = (name: string) => page.getByRole("tab", { name, exact: true }).click();
    await tab(en ? "Cost & traffic" : "成本与流量");
    const costSection = page.getByRole("region", {
      name: en ? "Historical cost and traffic record" : "历史成本与流量记录",
      exact: true,
    });
    await costSection.getByText(oldCost.notes, { exact: true }).waitFor();
    assert.equal(await costSection.getByText("0 USD", { exact: true }).count(), 1);
    assert.equal(await costSection.getByRole("textbox").count(), 0);
    assert.equal(await costSection.getByRole("button", { name: en ? "Edit record" : "编辑记录", exact: true }).count(), 0);
    await tab(en ? "Update history" : "更新记录");
    const region = page.getByRole("region", {
      name: en ? "Update history" : "更新记录",
      exact: true,
    });
    await region
      .getByText(en ? "Current configuration" : "当前配置", { exact: true })
      .waitFor();
    await region
      .getByText(en ? "Saved by you" : "由你保存", { exact: true })
      .waitFor();
    await region
      .getByRole("button", { name: en ? "Details" : "详情", exact: true })
      .nth(1)
      .click();
    await region
      .getByText(en ? /This is the capture time/ : /此处时间为捕获时间/)
      .waitFor();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-history-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    await tab(en ? "Failed changes" : "保存失败");
    const failures = page.getByRole("region", {
      name: en ? "Unapplied changes" : "未应用的修改",
      exact: true,
    });
    await failures
      .getByText(en ? "Configuration save failed" : "保存配置失败", {
        exact: true,
      })
      .waitFor();
    assert.equal(
      await failures
        .getByRole("button", {
          name: en ? "Compare configuration" : "对比配置",
          exact: true,
        })
        .count(),
      0,
    );
    assert.equal(
      await failures
        .getByText(en ? "Current configuration" : "当前配置", { exact: true })
        .count(),
      0,
    );
    await failures.scrollIntoViewIfNeeded();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-failures-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    await page.reload();
    await failures.getByText(en ? "Configuration save failed" : "保存配置失败", {exact:true}).waitFor();
    await tab(en ? "Update history" : "更新记录");
    await region
      .getByText(en ? "Current configuration" : "当前配置", { exact: true })
      .waitFor();
    await page.route("**/history", (route: any) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "storage_unavailable",
            message: "Unavailable",
            retryable: true,
            next_action: "retry",
          },
          request_id: crypto.randomUUID(),
        }),
      }),
    );
    await page
      .getByRole("button", { name: en ? "Refresh latest" : "刷新最新记录" })
      .click();
    await region.getByRole("alert").waitFor();
    assert.equal(
      await region.locator("li").count(),
      0,
      "failed history refresh must hide cached records",
    );
    assert.equal(
      await region
        .getByRole("button", {
          name: en ? "Compare configuration" : "对比配置",
          exact: true,
        })
        .count(),
      0,
    );
    assert.equal(
      await region
        .getByText(en ? "Current configuration" : "当前配置", { exact: true })
        .count(),
      0,
    );
    await region.scrollIntoViewIfNeeded();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-history-refresh-error-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    await page.unroute("**/history");
    await region
      .getByRole("button", {
        name: en ? "Check again" : "重新检查",
        exact: true,
      })
      .click();
    await region.getByRole("alert").waitFor({ state: "detached" });
    await tab(en ? "Failed changes" : "保存失败");
    for (const status of [503, 403]) {
      await page.route("**/failures", (route: any) =>
        route.fulfill({
          status,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: status === 403 ? "forbidden" : "storage_unavailable",
              message: "Unavailable",
              retryable: status === 503,
            },
            request_id: crypto.randomUUID(),
          }),
        }),
      );
      await page
        .getByRole("button", {
          name: en ? "Refresh latest" : "刷新最新记录",
          exact: true,
        })
        .click();
      await failures.getByRole("alert").waitFor();
      assert.equal(
        await failures.locator("li").count(),
        0,
        "failed refresh must hide cached failure events",
      );
      await failures.scrollIntoViewIfNeeded();
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `subscription-failures-refresh-${status}-${lang}.png`,
          ),
          fullPage: false,
          animations: "disabled",
        });
      await page.unroute("**/failures");
      await failures
        .getByRole("button", {
          name: en ? "Check again" : "重新检查",
          exact: true,
        })
        .click();
      await failures
        .getByText(en ? "Configuration save failed" : "保存配置失败", {
          exact: true,
        })
        .waitFor();
    }
    if (
      process.env.PALSPROXY_DEMO_URL &&
      process.env.PALSPROXY_SCREENSHOT_DIR
    ) {
      const demo = await browser.newContext({ viewport: page.viewportSize()! });
      const reference = await demo.newPage();
      await reference.goto(
        process.env.PALSPROXY_DEMO_URL + "/#/profiles/daily?tab=history",
      );
      await reference
        .getByRole("heading", { name: "更新记录", exact: true })
        .waitFor();
      await reference.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-history-demo-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
      await demo.close();
    }
    await context.close();
  }
  // Exercise real pagination and the empty state without using synthetic API responses.
  for (let revision = 2; revision < 52; revision++) {
    assert.equal(
      (
        await f.request(
          `/subscriptions/${sub.id}`,
          "alice",
          "PUT",
          { ...input, name: `Daily connection ${revision}` },
          { "If-Match": `"${revision}"` },
        )
      ).status,
      200,
    );
  }
  const context = await spaContext(browser, f, origin, "en"),
    page = await context.newPage();
  await page.goto(origin + `/#/subscriptions/${sub.id}?tab=history`);
  const region = page.getByRole("region", {
    name: "Update history",
    exact: true,
  });
  await region.getByRole("button", { name: "Next page", exact: true }).click();
  await region
    .getByText("Pre-upgrade configuration", { exact: true })
    .waitFor();
  assert(page.url().includes("historyCursor=3"));
  assert.equal(await region.locator("li").count(), 2);
  await page.reload();
  await region
    .getByText("Pre-upgrade configuration", { exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Refresh latest", exact: true })
    .click();
  await region.getByText("Current configuration", { exact: true }).waitFor();
  assert(!page.url().includes("historyCursor"));
  await page.route("**/history", (route: any) =>
    route.fulfill({
      status: 403,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "forbidden", message: "Unavailable", retryable: false },
      }),
    }),
  );
  await page
    .getByRole("button", { name: "Refresh latest", exact: true })
    .click();
  await region.getByRole("alert").waitFor();
  assert.equal(await region.locator("li").count(), 0);
  assert.equal(
    await region
      .getByRole("button", { name: "Next page", exact: true })
      .count(),
    0,
  );
  await page.unroute("**/history");
  await region
    .getByRole("button", { name: "Check again", exact: true })
    .click();
  await region.getByText("Current configuration", { exact: true }).waitFor();
  await f.db
    .prepare("DELETE FROM subscription_history WHERE subscription_id=?")
    .bind(sub.id)
    .run();
  await page
    .getByRole("button", { name: "Refresh latest", exact: true })
    .click();
  await region
    .getByText("No configuration history yet.", { exact: false })
    .waitFor();
  await context.close();
});
