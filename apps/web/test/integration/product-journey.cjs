const { chromium } = require(
  process.env.PALSPROXY_PLAYWRIGHT_MODULE || "playwright",
);
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
(async () => {
  const b = await chromium.launch({
    headless: true,
    ...(process.env.PALSPROXY_CHROME_BIN
      ? { executablePath: process.env.PALSPROXY_CHROME_BIN }
      : {}),
  });
  const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  const origin = process.env.PALSPROXY_TEST_ORIGIN || "http://127.0.0.1:8788";
  assert(
    ["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname),
  );
  const snapshot = async (name) => {
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await p.screenshot({
        path: require("node:path").join(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          name,
        ),
        fullPage: false,
      });
  };
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  try {
    await p.goto(origin);
    await p.locator("#login-email").fill("owner@example.invalid");
    await p
      .locator("#login-password")
      .fill("synthetic-browser-test-password-1");
    await p
      .getByRole("button", { name: "使用邮箱密码登录", exact: true })
      .click();
    await p.getByRole("heading", { name: "我的订阅", exact: true }).waitFor();
    await snapshot("palsproxy-live-cards-desktop.png");
    const prefix = "页面还原验收 " + Date.now();
    const headers = { Origin: origin, "Idempotency-Key": randomUUID() };
    const created = await p.request.post(origin + "/api/v1/sources", {
      headers,
      data: {
        name: prefix,
        kind: "manual",
        nodes: [
          {
            name: "Tokyo test",
            protocol: "ss",
            server: "example.invalid",
            port: 443,
            password: "synthetic-ui-test",
            cipher: "aes-128-gcm",
          },
        ],
      },
    });
    assert.equal(created.status(), 201);
    const source = await created.json();
    assert.equal(source.sharing.visibility, "private");
    await p.goto(origin + "/#/sources/" + source.id);
    await p.getByRole("heading", { name: prefix, exact: true }).waitFor();
    assert.equal(await p.getByRole("dialog").count(), 0);
    await p.getByRole("button", { name: "用于订阅", exact: true }).click();
    await p
      .getByRole("dialog")
      .getByRole("button", { name: "创建订阅", exact: true })
      .click();
    await p.waitForURL("**/#/subscriptions/new?source=*");
    await p.getByLabel("订阅名称", { exact: true }).fill(prefix);
    await p.locator("strong").filter({ hasText: prefix }).waitFor();
    let response = p.waitForResponse(
      (r) =>
        r.url().endsWith("/api/v1/subscriptions") &&
        r.request().method() === "POST",
    );
    await p
      .getByRole("main")
      .getByRole("button", { name: "创建订阅", exact: true })
      .click();
    const saved = await response;
    assert.equal(saved.status(), 201);
    const sub = await saved.json();
    await p.waitForURL("**/#/subscriptions/" + sub.id);
    await p.reload();
    await p.getByRole("heading", { name: prefix, exact: true }).waitFor();
    assert.equal(await p.getByRole("dialog").count(), 0);
    const before = await (
      await p.request.get(origin + "/api/v1/subscriptions/" + sub.id + "/link")
    ).json();
    const second = await (
      await p.request.post(origin + "/api/v1/sources", {
        headers: { ...headers, "Idempotency-Key": randomUUID() },
        data: {
          name: prefix + " second",
          kind: "manual",
          nodes: [
            {
              name: "London test",
              protocol: "ss",
              server: "example.invalid",
              port: 444,
              password: "synthetic-ui-test",
              cipher: "aes-128-gcm",
            },
          ],
        },
      })
    ).json();
    await p.goto(origin + "/#/sources/" + second.id);
    await p.getByRole("button", { name: "用于订阅", exact: true }).click();
    await p
      .getByRole("combobox", { name: "选择现有订阅", exact: true })
      .click();
    await p.getByRole("option", { name: prefix, exact: true }).click();
    await p
      .getByRole("button", { name: "添加并检查变更", exact: true })
      .click();
    await p.waitForURL("**/subscriptions/" + sub.id + "?**");
    assert.equal(
      (
        await (
          await p.request.get(origin + "/api/v1/subscriptions/" + sub.id)
        ).json()
      ).inputs.length,
      1,
    );
    response = p.waitForResponse(
      (r) =>
        r.url().endsWith("/api/v1/subscriptions/" + sub.id) &&
        r.request().method() === "PUT",
    );
    await p.getByRole("button", { name: "保存修改", exact: true }).click();
    assert.equal((await response).status(), 200);
    const updated = await (
      await p.request.get(origin + "/api/v1/subscriptions/" + sub.id)
    ).json();
    assert.equal(updated.inputs.length, 2);
    assert.equal(
      (
        await (
          await p.request.get(
            origin + "/api/v1/subscriptions/" + sub.id + "/link",
          )
        ).json()
      ).url,
      before.url,
    );
    await snapshot("palsproxy-live-subscription-detail.png");
    await p.goto(origin + "/#/circle");
    const members = await (
      await p.request.get(origin + "/api/v1/members")
    ).json();
    const alice = members.items.find(
      (member) => member.display_name === "Alice",
    );
    const shares = p.waitForResponse((response) =>
      response.url().includes("/api/v1/sources?owner_id=" + alice.id),
    );
    await p
      .locator("article")
      .filter({ has: p.getByRole("heading", { name: "Alice", exact: true }) })
      .getByRole("button", { name: "查看资料与分享", exact: true })
      .click();
    const sharedResponse = await shares;
    assert.equal(sharedResponse.status(), 200);
    const sharedItems = (await sharedResponse.json()).items;
    assert(
      sharedItems.every(
        (source) =>
          source.owner_id === alice.id &&
          source.sharing.visibility !== "private",
      ),
    );
    await p
      .getByRole("dialog")
      .getByRole("heading", { name: "对你可见的分享", exact: true })
      .waitFor();
    await p.keyboard.press("Escape");
    await snapshot("palsproxy-live-circle.png");
    await p.getByRole("tab", { name: "我的分享", exact: true }).click();
    await p.getByRole("heading", { name: "我的分享", exact: true }).waitFor();
    const recipes = await (
      await p.request.get(origin + "/api/v1/recipes")
    ).json();
    const recipe = recipes.items.find((item) => item.version > 1);
    if (recipe) {
      await p.goto(
        origin +
          "/#/recipes?recipe=" +
          recipe.id +
          "&version=" +
          recipe.version,
      );
      await p
        .getByRole("heading", { name: recipe.name, exact: true })
        .waitFor();
      await p.getByRole("tab", {name:"只读代码",exact:true}).click();
      await p.locator("pre").waitFor();
      assert.equal(await p.getByRole("dialog").count(), 0);
      await p.getByRole("tab", {name:"版本",exact:true}).click();
      await p.getByRole("link", { name: "上一版本", exact: true }).click();
      await p.waitForURL((url) =>
        url.hash.includes("/versions/" + (recipe.version - 1)),
      );
      await p.reload();
      await p.getByRole("tab", {name:"只读代码",exact:true}).click();
      await p.locator("pre").waitFor();
      assert.equal(await p.locator("textarea").count(), 0);
    }
    await p.getByRole("link", { name: "自建服务器", exact: true }).click();
    const machines = await (
      await p.request.get(origin + "/api/v1/machines")
    ).json();
    if (machines.items.length) {
      await p.goto(origin + "/#/machines/" + machines.items[0].id);
      await p.getByRole("tab", { name: "监控", exact: true }).click();
      assert(p.url().includes("tab=monitoring"));
      await p.reload();
      await p.getByRole("tab", { name: "监控", exact: true }).waitFor();
      await snapshot("palsproxy-live-machine-monitoring.png");
    }
    await p.goto(origin + "/#/subscriptions");
    await p.getByRole("heading", { name: "我的订阅", exact: true }).waitFor();
    await p.setViewportSize({ width: 390, height: 844 });
    await p.getByRole("button", { name: "打开导航", exact: true }).click();
    await p
      .getByRole("dialog")
      .getByRole("link", { name: "来源库", exact: true })
      .click();
    await p.waitForURL("**/#/sources");
    assert.equal(await p.getByRole("dialog").count(), 0);
    await p.getByRole("heading", { name: "来源库", exact: true }).waitFor();
    await p.getByRole("button", { name: prefix, exact: true }).waitFor();
    assert(
      await p.locator("body").evaluate((e) => e.scrollWidth <= innerWidth + 1),
    );
    await snapshot("palsproxy-live-mobile.png");
    await p.getByRole("combobox", { name: "语言", exact: true }).click();
    await p.getByRole("option", { name: "English", exact: true }).click();
    await p
      .getByRole("button", { name: "Open navigation", exact: true })
      .click();
    await p
      .getByRole("dialog")
      .getByRole("link", { name: "My subscriptions", exact: true })
      .click();
    await p
      .getByRole("heading", { name: "My subscriptions", exact: true })
      .waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "PASS sidebar/deep links/refresh/mobile/en; source to new subscription; add source requires save; stable link.",
    );
  } finally {
    await p.request.post(origin + "/api/v1/auth/logout", {
      headers: { Origin: origin },
      data: {},
    });
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
