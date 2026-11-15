const { chromium } = require(
  process.env.PALSPROXY_PLAYWRIGHT_MODULE || "playwright",
);
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

(async () => {
  const origin = process.env.PALSPROXY_TEST_ORIGIN || "http://127.0.0.1:8788";
  const url = new URL(origin);
  assert(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname));
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.PALSPROXY_CHROME_BIN
      ? { executablePath: process.env.PALSPROXY_CHROME_BIN }
      : {}),
  });
  const pages = [];
  const errors = [];
  async function login(name) {
    const context = await browser.newContext({ locale: "zh-CN" });
    await context.addInitScript(() =>
      localStorage.setItem("palsproxy.language", "zh-CN"),
    );
    const page = await context.newPage();
    pages.push(page);
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(origin + "/#/sources");
    await page
      .locator("#login-email")
      .fill(name.toLowerCase() + "@example.invalid");
    await page
      .locator("#login-password")
      .fill(
        name === "Owner"
          ? "synthetic-browser-test-password-1"
          : `PalsProxy-${name}-Test-2026!`,
      );
    await page
      .getByRole("button", { name: "使用邮箱密码登录", exact: true })
      .click();
    await page.getByRole("link", { name: "我的订阅", exact: true }).waitFor();
    return page;
  }
  const headers = () => ({ Origin: origin, "Idempotency-Key": randomUUID() });
  try {
    const alice = await login("Alice"),
      bob = await login("Bob"),
      carol = await login("Carol");
    const members = await (
      await alice.request.get(origin + "/api/v1/members")
    ).json();
    const carolId = members.items.find(
      (member) => member.display_name === "Carol",
    ).id;
    const sourceName = "跨成员页面来源 " + Date.now();
    const created = await alice.request.post(origin + "/api/v1/sources", {
      headers: headers(),
      data: {
        name: sourceName,
        kind: "manual",
        sharing: {
          visibility: "circle",
          groups: [],
          excluded_member_ids: [carolId],
        },
        nodes: [
          {
            name: "Synthetic",
            protocol: "ss",
            server: "example.invalid",
            port: 443,
            password: "synthetic-sharing-test",
            cipher: "aes-128-gcm",
          },
        ],
      },
    });
    assert.equal(created.status(), 201);
    const source = await created.json();
    await bob.reload();
    await bob.getByRole("button", { name: sourceName, exact: true }).waitFor();
    await carol.reload();
    const carolList = await carol.request.get(origin + "/api/v1/sources");
    assert(
      !(await carolList.json()).items.some((item) => item.id === source.id),
    );
    assert.equal(
      (
        await carol.request.get(origin + "/api/v1/sources/" + source.id)
      ).status(),
      404,
    );
    assert.equal(
      await carol
        .getByRole("button", { name: sourceName, exact: true })
        .count(),
      0,
    );

    await bob.getByRole("link", { name: "我的订阅", exact: true }).click();
    await bob.getByRole("link", { name: "创建订阅", exact: true }).click();
    const dialog = bob.getByRole("main");
    const subscriptionName = "跨成员页面订阅 " + Date.now();
    await dialog.getByLabel("订阅名称", { exact: true }).fill(subscriptionName);
    await dialog
      .getByRole("checkbox", { name: new RegExp(sourceName) })
      .check();
    const creation = bob.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/subscriptions") &&
        response.request().method() === "POST",
    );
    await dialog.getByRole("button", { name: "创建订阅", exact: true }).click();
    const response = await creation;
    assert.equal(response.status(), 201);
    const subscription = await response.json();
    const link = await (
      await bob.request.get(
        origin + `/api/v1/subscriptions/${subscription.id}/link`,
      )
    ).json();
    const download = await bob.request.get(link.url);
    assert.equal(download.status(), 200);
    assert((await download.text()).includes("example.invalid"));

    await alice.goto(origin + "/#/sources/" + source.id + "?tab=usage");
    await alice.getByRole("cell", { name: "Bob", exact: true }).waitFor();
    assert.equal(
      await alice.getByText(subscriptionName, { exact: true }).count(),
      0,
    );
    await alice.getByRole("tab", { name: "分享与限制", exact: true }).click();
    await alice
      .getByRole("combobox", { name: "分享范围", exact: true })
      .click();
    await alice.getByRole("option", { name: "仅自己", exact: true }).click();
    await alice
      .getByRole("button", { name: "预览分享变化", exact: true })
      .click();
    await alice
      .getByRole("region", { name: "确认分享与限制", exact: true })
      .waitFor();
    const change = alice.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/sources/" + source.id + "/sharing") &&
        response.request().method() === "PUT",
    );
    await alice
      .getByRole("main")
      .getByRole("button", { name: "保存分享设置", exact: true })
      .click();
    assert.equal((await change).status(), 200);
    assert.equal((await bob.request.get(link.url)).status(), 409);
    await bob.reload();
    await bob.getByRole("link", { name: "我的订阅", exact: true }).click();
    await bob
      .getByRole("link", { name: subscriptionName, exact: true })
      .click();
    await bob.getByText("记录不存在或不可访问。", { exact: true }).waitFor();
    assert.equal(
      (await bob.request.get(origin + "/api/v1/sources/" + source.id)).status(),
      404,
    );
    const owner = await login("Owner");
    const bobId = members.items.find(
      (member) => member.display_name === "Bob",
    ).id;
    const groupResponse = await owner.request.post(origin + "/api/v1/groups", {
      headers: headers(),
      data: { name: "分组页面验收 " + Date.now() },
    });
    assert.equal(groupResponse.status(), 201);
    const group = await groupResponse.json();
    const groupPath = origin + "/api/v1/groups/" + group.id + "/members";
    assert.equal(
      (
        await owner.request.put(groupPath, {
          headers: { ...headers(), "If-Match": '"1"' },
          data: { member_ids: [bobId] },
        })
      ).status(),
      200,
    );
    let current = await (
      await alice.request.get(origin + "/api/v1/sources/" + source.id)
    ).json();
    assert.equal(
      (
        await alice.request.patch(origin + "/api/v1/sources/" + source.id, {
          headers: { ...headers(), "If-Match": '"' + current.revision + '"' },
          data: {
            name: current.name,
            record: current.record,
            status: current.status,
            sharing: {
              visibility: "groups",
              groups: [{ id: group.id, revision: 2, member_ids: [bobId] }],
              excluded_member_ids: [],
            },
          },
        })
      ).status(),
      200,
    );
    assert.equal(
      (
        await owner.request.put(groupPath, {
          headers: { ...headers(), "If-Match": '"2"' },
          data: { member_ids: [bobId, carolId] },
        })
      ).status(),
      200,
    );
    assert.equal(
      (
        await carol.request.get(origin + "/api/v1/sources/" + source.id)
      ).status(),
      404,
    );
    await alice.goto(origin + "/#/sources/" + source.id + "?tab=sharing");
    await alice.reload();
    await alice
      .getByText("当前名单已确认 1 人 · 新增待确认 1 人", { exact: true })
      .waitFor();
    await alice
      .getByRole("button", { name: "确认当前成员名单", exact: true })
      .click();
    await alice
      .getByText("当前名单已确认 2 人 · 新增待确认 0 人", { exact: true })
      .waitFor();
    await alice
      .getByRole("button", { name: "预览分享变化", exact: true })
      .click();
    await alice
      .getByRole("region", { name: "确认分享与限制", exact: true })
      .waitFor();
    const approval = alice.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/sources/" + source.id + "/sharing") &&
        response.request().method() === "PUT",
    );
    await alice
      .getByRole("main")
      .getByRole("button", { name: "保存分享设置", exact: true })
      .click();
    assert.equal((await approval).status(), 200);
    assert.equal(
      (
        await carol.request.get(origin + "/api/v1/sources/" + source.id)
      ).status(),
      200,
    );
    assert.equal(
      (
        await owner.request.put(groupPath, {
          headers: { ...headers(), "If-Match": '"3"' },
          data: { member_ids: [carolId] },
        })
      ).status(),
      200,
    );
    assert.equal(
      (await bob.request.get(origin + "/api/v1/sources/" + source.id)).status(),
      404,
    );
    current = await (
      await alice.request.get(origin + "/api/v1/sources/" + source.id)
    ).json();
    assert.equal(
      (
        await alice.request.patch(origin + "/api/v1/sources/" + source.id, {
          headers: { ...headers(), "If-Match": '"' + current.revision + '"' },
          data: {
            name: current.name,
            record: current.record,
            status: current.status,
            sharing: {
              visibility: "private",
              groups: [],
              excluded_member_ids: [],
            },
          },
        })
      ).status(),
      200,
    );
    assert.deepEqual(errors, []);
    console.log(
      "Sharing journey passed: Bob discovery/create/download, Carol exclusion, Alice usage summary, UI revocation, group expansion approval and removal.",
    );
  } finally {
    for (const page of pages)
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
