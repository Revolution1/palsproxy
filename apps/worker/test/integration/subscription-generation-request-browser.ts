import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { SubscriptionGenerationService } from "../../src/services/subscription-generation.ts";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("subscription history requests a real generation check and recovers a lost acknowledgment without repeating it", async (t) => {
  const origin = "http://127.0.0.1:18886",
    f = await circleFixture(t, { runtime: true, origin });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Local source",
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
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      sub = await (
        await f.request("/subscriptions", "alice", "POST", {
          name: "Daily connection",
          target: "clash-meta",
          inputs: [
            { source_id: source.id, required: true, selector: { mode: "all" } },
          ],
        })
      ).json();
    const context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    await page.goto(origin + `/#/subscriptions/${sub.id}?tab=history`);
    await page.getByRole("tab", {
      name: en ? "Configuration checks" : "配置检查",
      exact: true,
    }).click();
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
    const keys: string[] = [];
    if (en)
      await page.route("**/generation-requests", async (route: any) => {
        const request = route.request();
        keys.push((await request.allHeaders())["idempotency-key"]);
        if (keys.length > 1) return route.fallback();
        const result = await f.dispatch(request.url(), {
          method: "POST",
          headers: await request.allHeaders(),
          body: request.postData(),
        });
        assert.equal(result.status, 202);
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "internal_error",
              message: "Unavailable",
              retryable: true,
            },
          }),
        });
      });
    await region
      .getByRole("button", { name: en ? "Check now" : "重新检查", exact: true })
      .click();
    if (en) {
      await region
        .getByText(
          "The request outcome is unconfirmed. Retry to verify the same request without duplicating it.",
          { exact: true },
        )
        .waitFor();
      await region.scrollIntoViewIfNeeded();
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            "subscription-check-uncertain-en.png",
          ),
          fullPage: false,
          animations: "disabled",
        });
      await region
        .getByRole("button", { name: "Retry check request", exact: true })
        .click();
      assert.equal(keys.length, 2);
      assert.equal(keys[0], keys[1]);
    }
    await region
      .getByText(
        en
          ? "Check requested. Refresh to see its status; this does not mean the check passed."
          : "检查请求已提交。请刷新查看任务状态；这不表示检查已经通过。",
        { exact: true },
      )
      .waitFor();
    await region
      .getByText(en ? "Generation check passed" : "生成检查通过", {
        exact: true,
      })
      .first().waitFor({ timeout: 15000 });
    assert.equal(
      await f.db
        .prepare(
          "SELECT count(*) AS n FROM audit_events WHERE action='subscription.generation_requested' AND resource_id=?",
        )
        .bind(sub.id)
        .first("n"),
      1,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await region.scrollIntoViewIfNeeded();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-check-overview-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    await region
      .getByText(en ? "Output nodes: 1" : "检查结果：1 个节点", { exact: true })
      .waitFor();
    await page.reload();
    await region
      .getByText(en ? "Output nodes: 1" : "检查结果：1 个节点", { exact: true })
      .waitFor();
    await page.goto(origin + "/#/activity?object=subscription");
    const event = page.locator('.event-row[data-result="succeeded"]').filter({hasText: en ? "Recheck subscription" : "重检订阅"}).first();
    await event.getByRole("link",{name:"Daily connection",exact:true}).waitFor();
    if(process.env.PALSPROXY_SCREENSHOT_DIR) await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`generation-activity-${lang}.png`),fullPage:false,animations:"disabled"});
    await event.getByRole("link",{name:"Daily connection",exact:true}).click();
    await region.getByText(en ? "Result opened from activity" : "从活动打开的结果",{exact:true}).waitFor();
    assert.match(page.url(),/generation=[1-9][0-9]*/);
    await page.reload();
    await region.getByText(en ? "Result opened from activity" : "从活动打开的结果",{exact:true}).waitFor();
    async function checkSelectionInView() {
      await page.waitForLoadState("networkidle");
      const row = await region.locator('[aria-current="true"]').boundingBox();
      assert.ok(row && row.y > 64 && row.y + row.height <= page.viewportSize().height);
    }
    await checkSelectionInView();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    if(process.env.PALSPROXY_SCREENSHOT_DIR) await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`generation-selected-${lang}.png`),fullPage:false,animations:"disabled"});
    await f.db.prepare("UPDATE sources SET distribution_paused=1,revision=revision+1 WHERE id=?").bind(source.id).run();
    await f.db.prepare("UPDATE subscription_generation_state SET due_at=0 WHERE subscription_id=?").bind(sub.id).run();
    await new SubscriptionGenerationService(f.env).runPending();
    await page.goto(origin + "/#/activity?object=subscription");
    const failed = page.locator('.event-row[data-result="failed"]').filter({hasText:en?"Automatic subscription check":"自动检查订阅"}).first();
    await failed.getByRole("link",{name:"Daily connection",exact:true}).click();
    await region.getByText(en?"Result opened from activity":"从活动打开的结果",{exact:true}).waitFor();
    const selected = region.locator('[aria-current="true"]');
    await selected.getByText(en?"Generation check failed":"生成检查失败",{exact:true}).waitFor();
    await checkSelectionInView();
    if(process.env.PALSPROXY_SCREENSHOT_DIR) await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`generation-selected-failed-${lang}.png`),fullPage:false,animations:"disabled"});
    await f.db.prepare("UPDATE sources SET distribution_paused=0,revision=revision+1 WHERE id=?").bind(source.id).run();
    if(process.env.PALSPROXY_DEMO_URL && process.env.PALSPROXY_SCREENSHOT_DIR) {
      const demo=await browser.newContext({viewport:page.viewportSize()!}),reference=await demo.newPage();
      await reference.goto(process.env.PALSPROXY_DEMO_URL+"/#/profiles/daily");
      await reference.getByRole("heading",{name:"日常连接",exact:true}).waitFor();
      await reference.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`subscription-check-demo-${lang}.png`),fullPage:true,animations:"disabled"});
      await demo.close();
    }
    await context.unrouteAll({behavior:"wait"});
    await context.close();
  }
});
