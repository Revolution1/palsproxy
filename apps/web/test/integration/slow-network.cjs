const { chromium } = require(
  process.env.PALSPROXY_PLAYWRIGHT_MODULE || "playwright",
);
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

async function waitGate(promise) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(Error("Network test gate timed out")),
          20000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

(async () => {
  const origin = process.env.PALSPROXY_TEST_ORIGIN || "http://127.0.0.1:8788";
  const url = new URL(origin);
  assert(
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname),
    "Use an isolated local preview",
  );
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.PALSPROXY_CHROME_BIN
      ? { executablePath: process.env.PALSPROXY_CHROME_BIN }
      : {}),
  });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 1000 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    let releaseSources;
    const sourcesGate = new Promise((resolve) => {
      releaseSources = resolve;
    });
    let sourceHeld;
    const sourceStarted = new Promise((resolve) => {
      sourceHeld = resolve;
    });
    let holdSource = true;
    await page.route("**/api/v1/sources*", async (route) => {
      if (route.request().method() !== "GET" || !holdSource)
        return route.continue();
      holdSource = false;
      const response = await route.fetch();
      sourceHeld();
      await sourcesGate;
      await route.fulfill({ response });
    });
    await page.goto(origin + "/#/sources");
    await page.locator("#login-email").fill("owner@example.invalid");
    await page
      .locator("#login-password")
      .fill("synthetic-browser-test-password-1");
    await page
      .getByRole("button", { name: "使用邮箱密码登录", exact: true })
      .click();
    await waitGate(sourceStarted);
    await page.getByRole("link", { name: "我的订阅", exact: true }).waitFor();
    assert(await page.getByLabel("正在加载…", { exact: true }).isVisible());
    releaseSources();
    await page
      .getByLabel("正在加载…", { exact: true })
      .waitFor({ state: "hidden" });

    const name = "慢网验收 " + Date.now();
    const createdSource = await page.request.post(origin + "/api/v1/sources", {
      headers: { Origin: origin, "Idempotency-Key": randomUUID() },
      data: {
        name,
        kind: "manual",
        nodes: [
          {
            name: "Synthetic node",
            protocol: "ss",
            server: "example.invalid",
            port: 443,
            password: "synthetic-network-test",
            cipher: "aes-128-gcm",
          },
        ],
      },
    });
    assert.equal(createdSource.status(), 201);
    let failList = true,
      posts = 0,
      firstKey,
      firstId,
      releasePost,
      postCommitted;
    const postGate = new Promise((resolve) => {
      releasePost = resolve;
    });
    const committed = new Promise((resolve) => {
      postCommitted = resolve;
    });
    await page.route("**/api/v1/subscriptions", async (route) => {
      const request = route.request();
      if (request.method() === "GET" && failList) {
        failList = false;
        return route.abort("failed");
      }
      if (request.method() !== "POST") return route.continue();
      posts++;
      if (posts === 1) {
        firstKey = request.headers()["idempotency-key"];
        assert(firstKey);
        const response = await route.fetch();
        assert.equal(response.status(), 201);
        firstId = (await response.json()).id;
        postCommitted();
        await postGate;
        return route.abort("failed");
      }
      assert.equal(request.headers()["idempotency-key"], firstKey);
      return route.continue();
    });
    await page.getByRole("link", { name: "我的订阅", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "无法连接实例" }).waitFor();
    await page.getByRole("button", { name: "重新检查", exact: true }).click();
    await page.getByRole("alert").waitFor({ state: "hidden" });
    const refreshedSources = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/sources" &&
        response.request().method() === "GET",
    );
    await page.getByRole("link", { name: "创建订阅", exact: true }).click();
    await refreshedSources;
    const dialog = page.getByRole("main");
    await dialog.locator("#subscription-name").fill(name);
    for (let index = 0; index < 20; index++) {
      await dialog.getByRole("checkbox").first().waitFor();
      const choice = dialog.getByRole("checkbox", { name: new RegExp(name) });
      if (await choice.count()) {
        await choice.check();
        break;
      }
      const next = dialog.getByRole("button", { name: "下一页", exact: true });
      if (!(await next.count())) {
        await choice.waitFor();
        await choice.check();
        break;
      }
      await next.click();
    }
    const submit = dialog.getByRole("button", {
      name: "创建订阅",
      exact: true,
    });
    await submit.click();
    await waitGate(committed);
    assert(
      await dialog
        .getByRole("button", { name: "正在处理…", exact: true })
        .isDisabled(),
    );
    assert.equal(posts, 1);
    releasePost();
    await dialog.getByRole("alert").waitFor();
    const responsePromise = page.waitForResponse(
      (response) =>
        response.url() === origin + "/api/v1/subscriptions" &&
        response.request().method() === "POST",
    );
    await submit.click();
    const retried = await responsePromise;
    assert.equal(retried.status(), 201);
    assert.equal((await retried.json()).id, firstId);
    assert.equal(posts, 2);
    await page
      .getByRole("main")
      .getByRole("heading", { name, exact: true })
      .waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "PASS asynchronous shell, loading skeleton, list retry, disabled pending submit and lost-ack idempotent recovery",
    );
  } finally {
    await page.request.post(origin + "/api/v1/auth/logout", {
      headers: { Origin: origin },
    });
    await browser.close();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
