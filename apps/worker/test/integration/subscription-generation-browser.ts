import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import { SubscriptionGenerationService } from "../../src/services/subscription-generation.ts";

test("automatic generation distinguishes pending, passed, failed and unavailable history in both layouts", async (t) => {
  const origin = "http://127.0.0.1:18885",
    f = await circleFixture(t, { runtime: true, origin });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Automatic source",
      kind: "manual",
      nodes: [
        {
          name: "Home",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          password: "synthetic",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", {
      name: "Daily connection",
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    })
  ).json();
  const service = new SubscriptionGenerationService(f.env),
    browser = await launchBrowser();
  t.after(() => browser.close());
  const run = async (paused: boolean) => {
    await f.db
      .prepare(
        "UPDATE sources SET distribution_paused=?,revision=revision+1 WHERE id=?",
      )
      .bind(paused ? 1 : 0, source.id)
      .run();
    await f.db
      .prepare(
        "UPDATE subscription_generation_state SET due_at=0 WHERE subscription_id=?",
      )
      .bind(sub.id)
      .run();
    await service.runPending();
  };
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    if (en) {
      await f.db
        .prepare(
          "DELETE FROM subscription_generation_state WHERE subscription_id=?",
        )
        .bind(sub.id)
        .run();
      await f.db
        .prepare("DELETE FROM subscription_generations WHERE subscription_id=?")
        .bind(sub.id)
        .run();
    }
    await page.goto(origin + `/#/subscriptions/${sub.id}?tab=history`);
    await page.getByRole("tab", {name: en ? "Configuration checks" : "配置检查", exact:true}).click();
    const region = page.getByRole("region", {
      name: en ? "Configuration checks" : "配置检查",
      exact: true,
    });
    await region
      .getByText(
        en ? "No check for this configuration yet" : "尚未检查当前配置",
        { exact: true },
      )
      .waitFor();
    await run(false);
    const refresh = () =>
      page
        .getByRole("button", {
          name: en ? "Refresh latest" : "刷新最新记录",
          exact: true,
        })
        .click();
    await refresh();
    await region
      .getByText(en ? "Output nodes: 1" : "检查结果：1 个节点", {
        exact: true,
      })
      .waitFor();
    await region.scrollIntoViewIfNeeded();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-generation-success-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    await run(true);
    await refresh();
    await region
      .getByText(en ? "Generation check failed" : "生成检查失败", {
        exact: true,
      })
      .first()
      .waitFor();
    await region
      .getByText(
        en
          ? "A required source or selected node is unavailable. Check its status, sharing access and node selection."
          : "必选来源或所选节点当前不可用，请检查来源状态、分享范围和节点选择。",
        { exact: true },
      )
      .waitFor();
    assert.equal(await region.locator("li").count(), 2);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
      false,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-generation-failed-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    await page.route("**/generations", (route: any) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "storage_unavailable",
            message: "test",
            retryable: true,
          },
        }),
      }),
    );
    await refresh();
    await region.getByRole("alert").waitFor();
    assert.equal(await region.locator("li").count(), 0);
    await page.unroute("**/generations");
    await run(false);
    await region
      .getByRole("button", {
        name: en ? "Check again" : "重新检查",
        exact: true,
      })
      .click();
    await region.getByRole("alert").waitFor({ state: "detached" });
    assert.equal(await region.locator("li").count(), 3);
    await page.reload();
    await region
      .getByText(en ? "Generation check passed" : "生成检查通过", {
        exact: true,
      })
      .first()
      .waitFor();
    await context.close();
  }
});
