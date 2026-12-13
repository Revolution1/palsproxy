const { chromium } = require(
  process.env.PALSPROXY_PLAYWRIGHT_MODULE || "playwright",
);
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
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
  const page = await browser.newPage({ locale: "zh-CN" });
  const prefix = "分组表单验收 " + Date.now();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const headers = { Origin: origin, "Idempotency-Key": randomUUID() };
  const readGroup = async (id) => {
    let cursor = "";
    for (let count = 0; count < 30; count++) {
      const response = await page.request.get(
        origin + "/api/v1/groups" + (cursor ? "?cursor=" + cursor : ""),
      );
      assert.equal(response.status(), 200);
      const result = await response.json();
      const group = result.items.find((item) => item.id === id);
      if (group) return group;
      assert(result.next_cursor);
      cursor = result.next_cursor;
    }
    throw Error("Synthetic group not found");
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
    const members = await (
      await page.request.get(origin + "/api/v1/members")
    ).json();
    const alice = members.items.find(
      (member) => member.display_name === "Alice",
    );
    const bob = members.items.find((member) => member.display_name === "Bob");
    assert(alice && bob);
    const response = await page.request.post(origin + "/api/v1/groups", {
      headers,
      data: { name: prefix },
    });
    assert.equal(response.status(), 201);
    const group = await response.json();
    assert.equal(
      (
        await page.request.put(origin + `/api/v1/groups/${group.id}/members`, {
          headers: { ...headers, "If-Match": `"${group.revision}"` },
          data: { member_ids: [alice.id] },
        })
      ).status(),
      200,
    );
    await page.goto(origin + "/#/circle?tab=groups");
    let card;
    for (let count = 0; count < 30; count++) {
      await page.locator("article").first().waitFor();
      card = page.locator("article").filter({ hasText: prefix });
      if (await card.count()) break;
      await page.getByRole("button", { name: "下一页", exact: true }).click();
    }
    await card.getByRole("button", { name: "编辑", exact: true }).click();
    let modal = page.getByRole("dialog");
    await modal.getByRole("checkbox", { name: "Bob", exact: true }).check();
    await page.locator("#group-name").fill(prefix + " renamed");
    let pending = page.waitForResponse(
      (r) =>
        r.url().endsWith(`/api/v1/groups/${group.id}`) &&
        r.request().method() === "PATCH",
    );
    await modal.getByRole("button", { name: "保存名称", exact: true }).click();
    assert.equal((await pending).status(), 200);
    await modal
      .getByRole("heading", { name: prefix + " renamed", exact: true })
      .waitFor();
    assert(
      await modal
        .getByRole("checkbox", { name: "Bob", exact: true })
        .isChecked(),
    );
    assert.deepEqual((await readGroup(group.id)).member_ids, [alice.id]);
    pending = page.waitForResponse(
      (r) =>
        r.url().endsWith(`/api/v1/groups/${group.id}/members`) &&
        r.request().method() === "PUT",
    );
    await modal.getByRole("button", { name: "保存组员", exact: true }).click();
    assert.equal((await pending).status(), 200);
    await modal.waitFor({ state: "hidden" });
    assert.deepEqual(
      (await readGroup(group.id)).member_ids.sort(),
      [alice.id, bob.id].sort(),
    );
    await card.getByRole("button", { name: "编辑", exact: true }).click();
    modal = page.getByRole("dialog");
    await page.locator("#group-name").fill(prefix + " draft");
    const current = await readGroup(group.id);
    assert.equal(
      (
        await page.request.patch(origin + `/api/v1/groups/${group.id}`, {
          headers: { ...headers, "If-Match": `"${current.revision}"` },
          data: { name: prefix + " external", status: current.status },
        })
      ).status(),
      200,
    );
    pending = page.waitForResponse(
      (r) =>
        r.url().endsWith(`/api/v1/groups/${group.id}`) &&
        r.request().method() === "PATCH",
    );
    await modal.getByRole("button", { name: "保存名称", exact: true }).click();
    assert.equal((await pending).status(), 409);
    await modal
      .getByText("资源已有更新，草稿已保留", { exact: true })
      .waitFor();
    assert.equal(
      await page.locator("#group-name").inputValue(),
      prefix + " draft",
    );
    assert.equal((await readGroup(group.id)).name, prefix + " external");
    await modal
      .getByRole("button", { name: "检查后保留草稿", exact: true })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "检查后保留草稿", exact: true })
      .click();
    pending = page.waitForResponse(
      (r) =>
        r.url().endsWith(`/api/v1/groups/${group.id}`) &&
        r.request().method() === "PATCH",
    );
    await modal.getByRole("button", { name: "保存名称", exact: true }).click();
    assert.equal((await pending).status(), 200);
    assert.equal((await readGroup(group.id)).name, prefix + " draft");
    await modal.getByRole("button", { name: "关闭", exact: true }).click();
    assert.deepEqual(errors, []);
    console.log(
      "PASS independent group name/member drafts, revision conflict after external rename, explicit recovery and member preservation",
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
