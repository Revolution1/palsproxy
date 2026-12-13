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
  const writes = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (
      request.url().includes("/api/v1/") &&
      !["GET", "HEAD"].includes(request.method())
    )
      writes.push(request.url());
  });
  const headers = { Origin: origin, "Idempotency-Key": randomUUID() };
  const snapshot = async (name) => {
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: path.join(process.env.PALSPROXY_SCREENSHOT_DIR, name),
        fullPage: false,
      });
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
    const created = await page.request.post(origin + "/api/v1/machines", {
      headers,
      data: { name: "表单冲突验收 " + Date.now() },
    });
    assert.equal(created.status(), 201);
    const machine = await created.json();
    const apiPath = origin + "/api/v1/machines/" + machine.id;
    const read = async () => (await page.request.get(apiPath)).json();
    await page.goto(origin + `/#/machines/${machine.id}?tab=settings`);
    const name = page.locator("#machine-edit-name");
    const cost = page.getByLabel("月度成本", { exact: true });
    await cost.fill("25");
    await name.fill(machine.name + " renamed");
    let response = page.waitForResponse(
      (r) => r.url() === apiPath && r.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "保存名称", exact: true }).click();
    assert.equal((await response).status(), 200);
    await page
      .getByRole("heading", { name: machine.name + " renamed", exact: true })
      .waitFor();
    assert.equal(
      await cost.inputValue(),
      "25",
      "saving the name must preserve the record draft",
    );
    await page.getByRole("link", { name: "返回列表", exact: true }).click();
    await page.getByRole("alertdialog").waitFor();
    await page.getByRole("button", { name: "继续编辑", exact: true }).click();
    response = page.waitForResponse(
      (r) => r.url() === apiPath + "/record" && r.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "保存记录", exact: true }).click();
    assert.equal((await response).status(), 200);
    assert.equal((await read()).record.monthly_cost, 25);

    await cost.fill("40");
    const current = await read();
    const external = await page.request.put(apiPath + "/record", {
      headers: { ...headers, "If-Match": `"${current.revision}"` },
      data: { ...current.record, monthly_cost: 55 },
    });
    assert.equal(external.status(), 200);
    await page.getByRole("button", { name: "刷新", exact: true }).click();
    await page.getByText("资源已有更新，草稿已保留", { exact: true }).waitFor();
    assert.equal(await cost.inputValue(), "40");
    assert(
      await page
        .getByRole("button", { name: "保存记录", exact: true })
        .isDisabled(),
    );
    await snapshot("form-conflict-desktop.png");
    const beforeResolve = writes.length;
    await page
      .getByRole("button", { name: "检查后保留草稿", exact: true })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "检查后保留草稿", exact: true })
      .click();
    assert.equal(writes.length, beforeResolve);
    response = page.waitForResponse(
      (r) => r.url() === apiPath + "/record" && r.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "保存记录", exact: true }).click();
    assert.equal((await response).status(), 200);
    assert.equal((await read()).record.monthly_cost, 40);

    await cost.fill("-1");
    const beforeInvalid = writes.length;
    await page.getByRole("button", { name: "保存记录", exact: true }).click();
    await page
      .getByText("请检查此字段的格式或允许范围。", { exact: true })
      .waitFor();
    assert.equal(await cost.getAttribute("aria-invalid"), "true");
    assert.equal(writes.length, beforeInvalid);
    await page
      .getByRole("button", { name: "取消修改", exact: true })
      .last()
      .click();
    assert.equal(await cost.inputValue(), "40");

    await name.fill("保留中的服务器草稿");
    const latest = await read();
    assert.equal(
      (
        await page.request.put(apiPath, {
          headers: { ...headers, "If-Match": `"${latest.revision}"` },
          data: { name: machine.name + " externally changed" },
        })
      ).status(),
      200,
    );
    await page.getByRole("button", { name: "刷新", exact: true }).click();
    await page.getByText("资源已有更新，草稿已保留", { exact: true }).waitFor();
    assert.equal(await name.inputValue(), "保留中的服务器草稿");
    await page
      .getByRole("button", { name: "加载最新内容", exact: true })
      .click();
    await page
      .getByRole("button", { name: "放弃修改并离开", exact: true })
      .click();
    assert.equal(await name.inputValue(), machine.name + " externally changed");
    assert.equal(
      new URL(page.url()).hash,
      `#/machines/${machine.id}?tab=settings`,
    );

    await name.fill("后台请求失败时保留");
    await page.route(apiPath, (route) =>
      route.request().method() === "GET"
        ? route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              error: {
                code: "storage_unavailable",
                message: "Synthetic",
                retryable: true,
                next_action: "Retry",
              },
              request_id: "synthetic",
            }),
          })
        : route.continue(),
    );
    response = page.waitForResponse(
      (r) => r.url() === apiPath && r.status() === 503,
    );
    await page.getByRole("button", { name: "刷新", exact: true }).click();
    await response;
    await page.getByRole("button", { name: "重新检查", exact: true }).waitFor();
    // Query retries are finite; the editor must stay mounted during every attempt.
    assert.equal(await name.inputValue(), "后台请求失败时保留");
    await page.unroute(apiPath);
    await page.getByRole("button", { name: "刷新", exact: true }).click();
    assert.equal(await name.inputValue(), "后台请求失败时保留");
    await page
      .getByRole("button", { name: "取消修改", exact: true })
      .first()
      .click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("combobox", { name: "语言", exact: true }).click();
    await page.getByRole("option", { name: "English", exact: true }).click();
    await page.getByLabel("Monthly cost", { exact: true }).fill("-1");
    await page
      .getByRole("button", { name: "Save record", exact: true })
      .click();
    await page
      .getByText("Check this field's format or allowed range.", { exact: true })
      .waitFor();
    await snapshot("form-validation-mobile-en.png");
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS independent form drafts, version conflict review/no automatic write, schema field errors, background refresh failure, en mobile",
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
