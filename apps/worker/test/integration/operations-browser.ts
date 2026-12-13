import {
  activateWithKeyboard,
  assertAuditSurface,
  launchBrowser,
  spaContext,
} from "../fixtures/spa-browser.ts";

import app from "../../src/index.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";

for (const lang of ["zh-CN", "en"])
  test("operations cancel browser " + lang, async (t) => {
    const origin = "http://127.0.0.1:18844",
      f = await circleFixture(t, { runtime: true, origin });
    const source = await (
      await app.request(
        origin + "/api/v1/sources",
        {
          method: "POST",
          headers: {
            Origin: origin,
            Cookie: f.cookies.alice,
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify({
            name: "Travel subscription sync",
            kind: "subscription_url",
            url: "https://private.invalid/sub?token=SECRET",
          }),
        },
        f.env,
      )
    ).json();
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const context = await spaContext(browser, f, origin, lang, "owner"),
      page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e: Error) => errors.push(e.message));
    // Exercise the unavailable metric contract without replacing task authorization or actions.
    await context.route(
      origin + "/api/v1/admin/operations",
      async (route: any) => {
        const response = await f.dispatch(route.request().url(), {
          method: "GET",
          headers: await route.request().allHeaders(),
        });
        const data = await response.json();
        data.components.agents = null;
        await route.fulfill({
          status: response.status,
          contentType: "application/json",
          body: JSON.stringify(data),
        });
      },
    );
    await page.goto(origin + "/#/admin/operations");
    await page
      .getByText(lang === "en" ? "Unavailable" : "暂不可用", { exact: true })
      .waitFor();
    await page
      .getByRole("heading", { name: "Travel subscription sync", exact: true })
      .waitFor();
    await page
      .getByText(lang === "en" ? "On request" : "按需执行", { exact: true })
      .waitFor();
    assert.equal(
      await page
        .locator("article")
        .first()
        .evaluate((task: HTMLElement) => {
          const components = [...document.querySelectorAll("h2")].find(
            (heading) => /组件状态|Components/.test(heading.textContent ?? ""),
          );
          return !!(
            task.compareDocumentPosition(components!) &
            Node.DOCUMENT_POSITION_FOLLOWING
          );
        }),
      true,
    );
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        "operations-" + lang + ".png",
      ),
      fullPage: true,
    });
    await activateWithKeyboard(
      page.getByRole("button", {
        name: lang === "en" ? "Cancel task" : "取消任务",
        exact: true,
      }),
    );
    const dialog = page.getByRole("dialog");
    await activateWithKeyboard(
      dialog.getByRole("button", {
        name: lang === "en" ? "Cancel task" : "取消任务",
        exact: true,
      }),
    );
    await dialog.waitFor({ state: "hidden" });
    await page
      .getByText(lang === "en" ? "Cancelled" : "已取消", { exact: true })
      .waitFor();
    const job = await f.db
      .prepare("SELECT state FROM source_sync_jobs WHERE id=?")
      .bind(source.remote.sync.id)
      .first();
    assert.equal(job!.state, "cancelled");
    await activateWithKeyboard(
      page.locator("article").getByRole("link", {
        name: lang === "en" ? "Audit log" : "操作审计",
        exact: true,
      }),
    );
    await page
      .getByText(lang === "en" ? "Cancelled sync task" : "取消同步任务", {
        exact: true,
      })
      .waitFor();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.deepEqual(errors, []);
    await assertAuditSurface(page);
    await context.close();
  });
for (const lang of ["zh-CN", "en"])
  test("operations generation retry browser " + lang, async (t) => {
    const { SubscriptionGenerationService } =
      await import("../../src/services/subscription-generation.ts");
    const origin = "http://127.0.0.1:18844",
      f = await circleFixture(t, { runtime: true, origin });
    const request = async (path: string, input: unknown) =>
      app.request(
        origin + "/api/v1" + path,
        {
          method: "POST",
          headers: {
            Origin: origin,
            Cookie: f.cookies.alice,
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify(input),
        },
        f.env,
      );
    const source = await (
      await request("/sources", {
        name: "Private nodes",
        kind: "manual",
        nodes: [
          {
            name: "Node",
            protocol: "ss",
            server: "private.invalid",
            port: 443,
            cipher: "aes-128-gcm",
            password: "PRIVATE-PASSWORD",
          },
        ],
      })
    ).json();
    const sub = await (
      await request("/subscriptions", {
        name: "Personal subscription",
        target: "clash-meta",
        inputs: [
          { source_id: source.id, required: true, selector: { mode: "all" } },
        ],
      })
    ).json();
    await f.db
      .prepare(
        "INSERT INTO subscription_generation_state(subscription_id,status,error_code) VALUES(?,'failed','subscription_empty') ON CONFLICT(subscription_id) DO UPDATE SET status='failed',lease_until=0,error_code='subscription_empty'",
      )
      .bind(sub.id)
      .run();
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const context = await spaContext(browser, f, origin, lang, "owner"),
      page = await context.newPage();
    await page.goto(origin + "/#/admin/operations?kind=generation");
    await page
      .getByRole("heading", { name: "Personal subscription", exact: true })
      .waitFor();
    await activateWithKeyboard(
      page.getByRole("button", {
        name: lang === "en" ? "Queue again" : "重新排队",
        exact: true,
      }),
    );
    const dialog = page.getByRole("dialog");
    await activateWithKeyboard(
      dialog.getByRole("button", {
        name: lang === "en" ? "Queue again" : "重新排队",
        exact: true,
      }),
    );
    await dialog.waitFor({ state: "hidden" });
    await page
      .getByText(lang === "en" ? "Pending" : "待执行", { exact: true })
      .waitFor();
    await new SubscriptionGenerationService(f.env).runRequested(sub.id);
    await activateWithKeyboard(
      page.getByRole("button", {
        name: lang === "en" ? "Refresh" : "刷新",
        exact: true,
      }),
    );
    await page
      .getByText(lang === "en" ? "Succeeded" : "已成功", { exact: true })
      .waitFor();
    assert.ok(
      !(await page.locator("body").innerText()).includes("PRIVATE-PASSWORD"),
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        "operations-retry-" + lang + ".png",
      ),
      fullPage: true,
    });
    await assertAuditSurface(page);
    await context.close();
  });
