import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { Response } from "miniflare";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("inline source creation keeps the subscription draft, isolates submits and selects only after sync succeeds", async (t) => {
  let fail = true;
  const origin = "http://127.0.0.1:18811";
  const f = await circleFixture(t, {
    runtime: true,
    origin,

    outboundService: async () =>
      fail
        ? new Response("unavailable", { status: 503 })
        : new Response(
            "ss://" +
              btoa("aes-128-gcm:synthetic-inline") +
              "@example.invalid:443#Inline",
          ),
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    fail = true;
    const en = language === "en";
    const context = await spaContext(browser, f, origin, language);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    let subscriptionWrites = 0;
    let dropCreateResponse = true;
    let savedSourceId = "";
    const createRequests: { input: unknown; key: string }[] = [];
    await page.route(origin + "/api/v1/sources", async (route: any) => {
      const request = route.request();
      if (request.method() !== "POST") return route.fallback();
      const headers = await request.allHeaders();
      createRequests.push({
        input: request.postDataJSON(),
        key: headers["idempotency-key"],
      });
      if (!dropCreateResponse) return route.fallback();
      dropCreateResponse = false;
      const response = await f.dispatch(request.url(), {
        method: "POST",
        headers,
        body: request.postData(),
      });
      assert.equal(response.status, 201);
      savedSourceId = (await response.json()).id;
      return route.abort("failed");
    });
    page.on("request", (request: any) => {
      if (
        request.method() === "POST" &&
        request.url().endsWith("/subscriptions")
      )
        subscriptionWrites++;
    });
    await page.goto(origin + "/#/subscriptions/new");
    const name = page.getByRole("textbox", {
      name: en ? "Subscription name" : "订阅名称",
      exact: true,
    });
    await name.fill("Draft " + language);
    const add = page.getByRole("button", {
      name: en ? "Add source" : "添加来源",
      exact: true,
    });
    const dialog = page.getByRole("dialog", {
      name: en ? "Add source" : "添加来源",
      exact: true,
    });
    await add.click();
    await dialog
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true })
      .click();
    assert.equal(await page.getByRole("alertdialog").count(), 0);
    assert.equal(await name.inputValue(), "Draft " + language);
    await add.click();
    await dialog
      .getByRole("textbox", {
        name: en ? "Source name" : "来源名称",
        exact: true,
      })
      .fill("Discard this source");
    await dialog
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", {
        name: en ? "Discard and leave" : "放弃修改并离开",
        exact: true,
      })
      .click();
    assert.equal(await name.inputValue(), "Draft " + language);
    await add.click();
    await dialog
      .getByRole("textbox", {
        name: en ? "Source name" : "来源名称",
        exact: true,
      })
      .fill("Inline " + language);
    await dialog
      .locator("#upstream-url")
      .fill("https://example.invalid/inline-" + language);
    await dialog
      .getByRole("button", {
        name: en ? "Save source" : "保存来源",
        exact: true,
      })
      .click();
    const retryCreate = dialog.getByRole("button", {
      name: en ? "Retry the same request" : "重试同一请求",
      exact: true,
    });
    await retryCreate.waitFor();
    const feedback = dialog.getByRole("alert");
    await feedback.waitFor();
    const feedbackBox = await feedback.boundingBox();
    assert.ok(
      feedbackBox &&
        feedbackBox.y >= 0 &&
        feedbackBox.y + feedbackBox.height <= page.viewportSize()!.height,
    );
    assert.equal(await dialog.locator("#upstream-url").isDisabled(), true);
    assert.equal(subscriptionWrites, 0);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-inline-unconfirmed-${language}.png`,
        ),
        animations: "disabled",
      });
    await retryCreate.click();
    assert.deepEqual(createRequests[0], createRequests[1]);
    const newlySaved = page.getByRole("region", {
      name: en ? "Newly added source" : "新添加的来源",
      exact: true,
    });
    await newlySaved
      .getByText(en ? "Sync failed" : "同步失败", { exact: true })
      .waitFor();
    assert.ok(page.url().endsWith("/#/subscriptions/new"));
    assert.equal(await name.inputValue(), "Draft " + language);
    assert.equal(subscriptionWrites, 0);
    const sources = await (await f.request("/sources", "alice")).json();
    const source = sources.items.find(
      (item: any) => item.name === "Inline " + language,
    );
    assert.ok(source);
    assert.equal(source.id, savedSourceId);
    assert.equal(
      sources.items.filter((item: any) => item.name === "Inline " + language)
        .length,
      1,
    );
    assert.equal(source.nodes.length, 0);
    const unavailableLabel = page
      .locator('.source-choice [data-slot="label"]')
      .filter({ hasText: "Inline " + language });
    assert.equal(
      await unavailableLabel.getByRole("checkbox").isDisabled(),
      true,
    );
    assert.ok(
      await unavailableLabel
        .getByText("Inline " + language, { exact: true })
        .evaluate((name: HTMLElement) => name.clientWidth >= 80),
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-inline-failed-${language}.png`,
        ),
        fullPage: true,
      });
    fail = false;
    await newlySaved
      .getByRole("button", {
        name: en ? "Retry sync" : "重试同步",
        exact: true,
      })
      .click();
    const checkbox = page.getByRole("checkbox", {
      name: new RegExp("Inline " + language),
    });
    await checkbox.waitFor();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[role="checkbox"]')].some(
        (element) => element.getAttribute("aria-checked") === "true",
      ),
    );
    assert.equal(await checkbox.isChecked(), true);
    assert.equal(
      await checkbox
        .locator("..")
        .evaluate((label: HTMLElement) => getComputedStyle(label).display),
      "flex",
    );
    assert.equal(await name.inputValue(), "Draft " + language);
    assert.equal(subscriptionWrites, 0);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-inline-ready-${language}.png`,
        ),
        fullPage: true,
      });
    // Choosing later ends automatic selection, including after a subsequent successful sync.
    fail = true;
    await add.click();
    await dialog
      .getByRole("textbox", {
        name: en ? "Source name" : "来源名称",
        exact: true,
      })
      .fill("Later " + language);
    await dialog
      .locator("#upstream-url")
      .fill("https://example.invalid/later-" + language);
    await dialog
      .getByRole("button", {
        name: en ? "Save source" : "保存来源",
        exact: true,
      })
      .click();
    const pending = page.getByRole("region", {
      name: en ? "Newly added source" : "新添加的来源",
      exact: true,
    });
    await pending
      .getByText(en ? "Sync failed" : "同步失败", { exact: true })
      .waitFor();
    await pending
      .getByRole("button", {
        name: en
          ? "Choose later; keep the saved source"
          : "稍后选择，保留已保存来源",
        exact: true,
      })
      .click();
    await pending.waitFor({ state: "hidden" });
    const later = (
      await (await f.request("/sources", "alice")).json()
    ).items.find((item: any) => item.name === "Later " + language);
    assert.ok(later);
    fail = false;
    await page
      .locator(".source-choice")
      .filter({ hasText: "Later " + language })
      .getByRole("button", {
        name: en ? "Retry sync" : "重试同步",
        exact: true,
      })
      .click();
    await page
      .getByRole("textbox", {
        name: en ? "Search source names" : "搜索来源名称",
        exact: true,
      })
      .fill("Later " + language);
    const laterCheckbox = page.getByRole("checkbox", {
      name: new RegExp("Later " + language),
      disabled: false,
    });
    await laterCheckbox.waitFor();
    assert.equal(await laterCheckbox.isChecked(), false);
    assert.equal(await name.inputValue(), "Draft " + language);
    assert.equal(subscriptionWrites, 0);
    await page
      .getByRole("button", {
        name: en ? "Create subscription" : "创建订阅",
        exact: true,
      })
      .click();
    await page.waitForURL(/#\/subscriptions\/[a-f0-9-]+$/);
    assert.equal(subscriptionWrites, 1);
    const id = page.url().split("/subscriptions/")[1];
    const subscription = await (
      await f.request("/subscriptions/" + id, "alice")
    ).json();
    assert.deepEqual(
      subscription.inputs.map((input: any) => input.source_id),
      [source.id],
    );
    assert.equal(
      (await f.request("/subscriptions/" + id + "/link", "alice")).status,
      200,
    );
    await page.waitForLoadState("networkidle");
    await context.close();
  }
});
