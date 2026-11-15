const { chromium } = require(
  process.env.PALSPROXY_PLAYWRIGHT_MODULE || "playwright",
);
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
(async () => {
  const origin = process.env.PALSPROXY_TEST_ORIGIN || "http://127.0.0.1:8788";
  assert(
    ["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname),
  );
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.PALSPROXY_CHROME_BIN
      ? { executablePath: process.env.PALSPROXY_CHROME_BIN }
      : {}),
  });
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1440, height: 1000 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const prefix = "来源批选验收 " + Date.now();
  const createSource = async (suffix) => {
    const response = await page.request.post(origin + "/api/v1/sources", {
      headers: { Origin: origin, "Idempotency-Key": randomUUID() },
      data: {
        name: prefix + suffix,
        kind: "manual",
        nodes: [
          {
            name: "Synthetic SS " + suffix,
            protocol: "ss",
            server: "example.invalid",
            port: 443,
            password: "synthetic-source-selection",
            cipher: "aes-128-gcm",
          },
        ],
      },
    });
    assert.equal(response.status(), 201);
    return response.json();
  };
  const selectSources = async (sources) => {
    await page.goto(
      origin +
        "/#/sources?" +
        new URLSearchParams({
          view: "mine",
          q: prefix,
          kind: "manual",
          status: "active",
        }),
    );
    await page.getByRole("tab", { name: "我添加的", exact: true }).waitFor();
    assert.equal(
      await page
        .getByRole("textbox", { name: "搜索来源名称", exact: true })
        .inputValue(),
      prefix,
    );
    for (const source of sources)
      await page
        .getByRole("checkbox", { name: "选择来源 " + source.name, exact: true })
        .check();
    await page
      .getByText(`已选 ${sources.length} 个来源`, { exact: true })
      .waitFor();
  };
  try {
    await page.goto(origin + "/#/login");
    await page.locator("#login-email").fill("owner@example.invalid");
    await page
      .locator("#login-password")
      .fill("synthetic-browser-test-password-1");
    await page
      .getByRole("button", { name: "使用邮箱密码登录", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "我的订阅", exact: true })
      .waitFor();
    const a = await createSource(" A"),
      b = await createSource(" B");
    await selectSources([a, b]);
    await page.getByRole("link", { name: "创建订阅", exact: true }).click();
    await page.waitForURL((url) =>
      url.hash.startsWith("#/subscriptions/new?sources="),
    );
    await page.getByLabel("订阅名称", { exact: true }).fill(prefix);
    let response = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/v1/subscriptions") &&
        r.request().method() === "POST",
    );
    await page
      .getByRole("main")
      .getByRole("button", { name: "创建订阅", exact: true })
      .click();
    const created = await response;
    assert.equal(created.status(), 201);
    const subscription = await created.json();
    assert.deepEqual(
      subscription.inputs.map((input) => input.source_id).sort(),
      [a.id, b.id].sort(),
    );
    await page.waitForURL("**/#/subscriptions/" + subscription.id);
    const beforeLink = await (
      await page.request.get(
        origin + `/api/v1/subscriptions/${subscription.id}/link`,
      )
    ).json();
    const c = await createSource(" C");
    await selectSources([a, c]);
    await page
      .getByRole("button", { name: "加入已有订阅", exact: true })
      .click();
    const modal = page.getByRole("dialog");
    for (let attempt = 0; attempt < 20; attempt++) {
      await modal
        .getByRole("combobox", { name: "选择现有订阅", exact: true })
        .click();
      const option = page.getByRole("option", { name: prefix, exact: true });
      if (await option.count()) {
        await option.click();
        break;
      }
      await page.keyboard.press("Escape");
      const next = modal.getByRole("button", { name: "下一页", exact: true });
      assert(
        await next.count(),
        "created subscription must be discoverable across pages",
      );
      await next.click();
    }
    await modal
      .getByRole("button", { name: "添加并检查变更", exact: true })
      .click();
    await page.waitForURL((url) => url.hash.includes("addSources="));
    await page.getByRole("heading", { name: prefix, exact: true }).waitFor();
    assert.equal(
      (
        await (
          await page.request.get(
            origin + `/api/v1/subscriptions/${subscription.id}`,
          )
        ).json()
      ).inputs.length,
      2,
    );
    await page
      .getByRole("navigation", { name: "主导航", exact: true })
      .getByRole("link", { name: "来源库", exact: true })
      .click();
    await page.getByRole("alertdialog").waitFor();
    await page.getByRole("button", { name: "继续编辑", exact: true }).click();
    response = page.waitForResponse(
      (r) =>
        r.url().endsWith(`/api/v1/subscriptions/${subscription.id}`) &&
        r.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "保存修改", exact: true }).click();
    assert.equal((await response).status(), 200);
    const updated = await (
      await page.request.get(
        origin + `/api/v1/subscriptions/${subscription.id}`,
      )
    ).json();
    assert.deepEqual(
      updated.inputs.map((input) => input.source_id).sort(),
      [a.id, b.id, c.id].sort(),
    );
    const afterLink = await (
      await page.request.get(
        origin + `/api/v1/subscriptions/${subscription.id}/link`,
      )
    ).json();
    assert.equal(
      afterLink.url === beforeLink.url,
      true,
      "saving inputs preserves the private subscription URL",
    );
    assert.equal(afterLink.status, beforeLink.status);
    assert.equal(afterLink.revision, beforeLink.revision + 1);
    await page.goto(
      origin +
        "/#/sources?" +
        new URLSearchParams({
          view: "mine",
          q: prefix,
          kind: "manual",
          status: "active",
        }),
    );
    await page.reload();
    await page.getByRole("button", { name: a.name, exact: true }).waitFor();
    assert.equal(
      await page
        .getByRole("textbox", { name: "搜索来源名称", exact: true })
        .inputValue(),
      prefix,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: path.join(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          "source-selection-desktop.png",
        ),
        fullPage: false,
      });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("combobox", { name: "语言", exact: true }).click();
    await page.getByRole("option", { name: "English", exact: true }).click();
    assert.equal(
      await page
        .getByRole("textbox", { name: "Search source names", exact: true })
        .inputValue(),
      prefix,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: path.join(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          "source-selection-mobile-en.png",
        ),
        fullPage: false,
      });
    assert.deepEqual(errors, []);
    console.log(
      "PASS source filters/URL restoration, batch create, batch add with review/dirty guard, deduplication and stable link, en mobile",
    );
  } finally {
    await page.request
      .post(origin + "/api/v1/auth/logout", {
        headers: { Origin: origin },
        data: {},
      })
      .catch(() => {});
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
