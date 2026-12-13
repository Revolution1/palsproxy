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
    viewport: { width: 1440, height: 1000 },
    locale: "zh-CN",
  });
  const errors = [];
  const writes = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (
      request.url().includes("/api/v1/") &&
      !["GET", "HEAD"].includes(request.method())
    )
      writes.push({ url: request.url(), body: request.postData() });
  });
  const screenshot = async (name) => {
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: path.join(process.env.PALSPROXY_SCREENSHOT_DIR, name),
        fullPage: false,
      });
  };
  try {
    await page.goto(origin + "/#/login?returnTo=/sources");
    await page.locator("#login-email").fill("owner@example.invalid");
    await page
      .locator("#login-password")
      .fill("synthetic-browser-test-password-1");
    await page
      .getByRole("button", { name: "使用邮箱密码登录", exact: true })
      .click();
    await page.waitForURL("**/#/sources");
    await page.goto(origin + "/#/login");
    await page.waitForURL("**/#/subscriptions");
    await page.goto(origin + "/#/login?returnTo=https://example.invalid");
    await page.waitForURL("**/#/subscriptions");
    await page.goto(origin + "/#/sources");
    await page.getByRole("heading", { name: "来源库", exact: true }).waitFor();
    assert.equal(
      await page
        .getByRole("navigation", { name: "主导航", exact: true })
        .getByRole("link")
        .count(),
      6,
    );
    for (const [route, heading] of [
      ["sharing", "朋友圈"],
      ["domains", "在服务器内管理域名与证书"],
      ["pools", "从来源创建我的订阅"],
    ]) {
      await page.goto(origin + "/#/" + route);
      await page.getByRole("heading", { name: heading, exact: true }).waitFor();
      if (route === "sharing")
        await page
          .getByRole("tab", { name: "我的分享", exact: true })
          .waitFor();
    }
    await page
      .getByRole("navigation", { name: "主导航", exact: true })
      .getByRole("link", { name: "我的订阅", exact: true })
      .click();
    await page
      .getByRole("main")
      .getByRole("link", { name: "创建订阅", exact: true })
      .first()
      .click();
    const name = page.getByLabel("订阅名称", { exact: true });
    await name.fill("未保存导航验收");
    const beforeLeave = writes.length;
    await page
      .getByRole("navigation", { name: "主导航", exact: true })
      .getByRole("link", { name: "来源库", exact: true })
      .click();
    await page.getByRole("alertdialog").waitFor();
    await screenshot("alignment-unsaved-desktop.png");
    await page.getByRole("button", { name: "继续编辑", exact: true }).click();
    assert.equal(await name.inputValue(), "未保存导航验收");
    assert.equal(writes.length, beforeLeave);
    const unload = page.waitForEvent("dialog");
    const reload = page.reload().catch(() => {});
    const nativeDialog = await unload;
    assert.equal(nativeDialog.type(), "beforeunload");
    await nativeDialog.dismiss();
    await reload;
    assert.equal(await name.inputValue(), "未保存导航验收");
    await page.goBack();
    await page.getByRole("alertdialog").waitFor();
    await page.getByRole("button", { name: "继续编辑", exact: true }).click();
    assert.equal(await name.inputValue(), "未保存导航验收");
    await page
      .getByRole("navigation", { name: "主导航", exact: true })
      .getByRole("link", { name: "来源库", exact: true })
      .click();
    await page
      .getByRole("button", { name: "放弃修改并离开", exact: true })
      .click();
    await page.waitForURL("**/#/sources");
    assert.equal(writes.length, beforeLeave);

    await page
      .getByRole("navigation", { name: "主导航", exact: true })
      .getByRole("link", { name: "自建服务器", exact: true })
      .click();
    await page.getByRole("button", { name: "添加服务器", exact: true }).click();
    await page.getByLabel("服务器名称", { exact: true }).fill("未保存服务器");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "关闭", exact: true })
      .click();
    await page.getByRole("alertdialog").waitFor();
    await page.getByRole("button", { name: "继续编辑", exact: true }).click();
    assert.equal(
      await page.getByLabel("服务器名称", { exact: true }).inputValue(),
      "未保存服务器",
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "关闭", exact: true })
      .click();
    await page
      .getByRole("button", { name: "放弃修改并离开", exact: true })
      .click();
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.equal(writes.length, beforeLeave);

    const headers = { Origin: origin, "Idempotency-Key": randomUUID() };
    const prefix = "设计对齐 A0 " + Date.now();
    const created = await page.request.post(origin + "/api/v1/sources", {
      headers,
      data: {
        name: prefix,
        kind: "manual",
        nodes: [
          {
            name: "Synthetic SS",
            protocol: "ss",
            server: "example.invalid",
            port: 443,
            password: "synthetic-alignment-test",
            cipher: "aes-128-gcm",
          },
        ],
      },
    });
    assert.equal(created.status(), 201);
    const source = await created.json();
    await page.goto(origin + "/#/sources/" + source.id);
    const cost = page.getByLabel("月度成本", { exact: true });
    await cost.fill("25");
    const beforeCancel = writes.length;
    await page.getByRole("button", { name: "取消修改", exact: true }).click();
    assert.equal(await cost.inputValue(), "");
    assert.equal(writes.length, beforeCancel);
    await cost.fill("25");
    let response = page.waitForResponse(
      (r) =>
        r.url().endsWith(`/sources/${source.id}/record`) &&
        r.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "保存记录", exact: true }).click();
    assert.equal((await response).status(), 200);
    await page.getByRole("button", { name: "保存记录", exact: true }).waitFor();
    const changed = await (
      await page.request.get(origin + "/api/v1/sources/" + source.id)
    ).json();
    assert.equal(changed.record.monthly_cost, 25);
    assert.deepEqual(changed.sharing, source.sharing);
    assert.equal(changed.snapshot_id, source.snapshot_id);
    const beforeClear = writes.length;
    await page.getByRole("button", { name: "清空记录", exact: true }).click();
    assert.equal(writes.length, beforeClear);
    await page.getByRole("button", { name: "取消修改", exact: true }).click();
    assert.equal(await cost.inputValue(), "25");

    const beforeArchive = writes.length;
    await page.getByRole("button", { name: "归档来源", exact: true }).click();
    await page.getByRole("alertdialog").waitFor();
    await page.getByRole("button", { name: "取消", exact: true }).click();
    assert.equal(writes.length, beforeArchive);

    await page.goto(origin + `/#/subscriptions/new?source=${source.id}`);
    await page.getByLabel("订阅名称", { exact: true }).fill(prefix);
    response = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/v1/subscriptions") &&
        r.request().method() === "POST",
    );
    await page
      .getByRole("main")
      .getByRole("button", { name: "创建订阅", exact: true })
      .click();
    const saved = await response;
    assert.equal(saved.status(), 201);
    const subscription = await saved.json();
    await page.waitForURL("**/#/subscriptions/" + subscription.id);
    assert.equal(await page.getByRole("alertdialog").count(), 0);
    await page.getByRole("button", { name: "暂停订阅", exact: true }).click();
    await page.getByRole("alertdialog").waitFor();
    const beforePauseCancel = writes.length;
    await page.getByRole("button", { name: "取消", exact: true }).click();
    assert.equal(writes.length, beforePauseCancel);
    await page.getByRole("button", { name: "暂停订阅", exact: true }).click();
    response = page.waitForResponse(
      (r) =>
        r.url().endsWith(`/subscriptions/${subscription.id}/status`) &&
        r.request().method() === "PUT",
    );
    await page.getByRole("alertdialog").getByRole("button", { name: "暂停订阅", exact: true }).click();
    assert.equal((await response).status(), 200);
    await page.getByRole("button", { name: "恢复订阅", exact: true }).waitFor();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(origin + "/#/subscriptions/new");
    await page.getByRole("combobox", { name: "语言", exact: true }).click();
    await page.getByRole("option", { name: "English", exact: true }).click();
    await page
      .getByLabel("Subscription name", { exact: true })
      .fill("Unsaved mobile draft");
    await page.getByRole("link", { name: "Back to list", exact: true }).click();
    await page.getByRole("alertdialog").waitFor();
    await screenshot("alignment-unsaved-mobile-en.png");
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await page
      .getByRole("button", { name: "Discard and leave", exact: true })
      .click();
    await page.waitForURL("**/#/subscriptions");
    assert.deepEqual(errors, []);
    console.log(
      "PASS A0 login/legacy routes, sidebar/back dirty protection, cancel/no-write, source records, create success, pause confirmation, English mobile",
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
