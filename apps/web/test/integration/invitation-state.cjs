const { chromium } = require(
  process.env.PALSPROXY_PLAYWRIGHT_MODULE || "playwright",
);
const assert = require("node:assert/strict");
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
  const owner = await browser.newPage({ locale: "zh-CN" });
  let invitation;
  try {
    await owner.goto(origin + "/#/login");
    await owner.locator("#login-email").fill("owner@example.invalid");
    await owner
      .locator("#login-password")
      .fill("synthetic-browser-test-password-1");
    await owner
      .getByRole("button", { name: "使用邮箱密码登录", exact: true })
      .click();
    await owner
      .getByRole("heading", { name: "我的订阅", exact: true })
      .waitFor();
    await owner.goto(origin + "/#/admin/invitations");
    await owner.getByRole("button", {name:"邀请朋友",exact:true}).click();
    await owner
      .locator("#invite-email")
      .fill("synthetic-join-preview@example.invalid");
    const createdResponse = owner.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/invitations") &&
        response.request().method() === "POST",
    );
    await owner.getByRole("button", { name: "创建邀请", exact: true }).click();
    const created = await createdResponse;
    assert.equal(created.status(), 201);
    invitation = await created.json();
    await owner.waitForFunction(
      () => document.getElementById("invite-email")?.value === "",
    );
    assert.ok(new URL(invitation.url).hash.startsWith("#/join?"));
    for (const [language, valid, revoked, back] of [
      [
        "zh-CN",
        "邀请有效，请使用 GitHub 验证身份并加入。",
        "邀请已被撤销。",
        "返回登录",
      ],
      [
        "en",
        "This invitation is valid. Verify your identity with GitHub to join.",
        "This invitation has been revoked.",
        "Back to sign in",
      ],
    ]) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
      });
      await context.addInitScript(
        (value) => localStorage.setItem("palsproxy.language", value),
        language,
      );
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(invitation.url);
      if (language === "zh-CN") {
        await page.getByRole("status").filter({ hasText: valid }).waitFor();
        const status = await (
          await owner.request.get(origin + "/api/v1/invitations")
        ).json();
        assert.equal(
          status.items.find((item) => item.id === invitation.id).consumed_at,
          null,
        );
        const response = await owner.request.post(
          origin + `/api/v1/invitations/${invitation.id}/revoke`,
          { headers: { Origin: origin }, data: {} },
        );
        assert.equal(response.status(), 200);
        await page.goto(invitation.url);
      }
      await page.getByRole("status").filter({ hasText: revoked }).waitFor();
      assert.equal(new URL(page.url()).hash, "");
      assert.equal(
        await page.getByText("synthetic-join-preview@example.invalid").count(),
        0,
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
            `alignment-invitation-${language}.png`,
          ),
          fullPage: true,
        });
      await page.getByRole("button", { name: back, exact: true }).click();
      await page.waitForURL("**/#/login");
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log(
      "PASS public invitation state/secret cleanup/no email leak/no consumption/revocation recovery, zh-CN/en mobile",
    );
  } finally {
    if (invitation)
      await owner.request
        .post(origin + `/api/v1/invitations/${invitation.id}/revoke`, {
          headers: { Origin: origin },
          data: {},
        })
        .catch(() => {});
    await owner.request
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
