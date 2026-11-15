const { chromium } = require(
  process.env.PALSPROXY_PLAYWRIGHT_MODULE || "playwright",
);
const assert = require("node:assert/strict");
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
  try {
    for (const [language, invalid, unavailable] of [
      [
        "zh-CN",
        "邀请链接格式无效，请向邀请人索取完整链接。",
        "此站点尚未启用可用的 GitHub 登录，暂时无法接受新成员邀请。请联系站点管理员。",
      ],
      [
        "en",
        "This invitation link is malformed. Ask the inviter for the complete link.",
        "GitHub sign-in is not available on this site, so new member invitations cannot be accepted yet. Contact the site administrator.",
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
      page.on("pageerror", (e) => errors.push(e.message));
      for (const fragment of [
        "invite=short",
        "invite=",
        "invite=" + "a".repeat(64) + "&invite=" + "b".repeat(64),
        "/join",
        "/join?invite=short",
      ]) {
        await page.goto(origin + "/#" + fragment);
        await page.getByRole("alert").filter({ hasText: invalid }).waitFor();
        await page.waitForURL((url) => url.hash === "");
        assert.equal(new URL(page.url()).hash, "");
      }
      await page.goto(origin + "/#invite=" + "a".repeat(64));
      await page.getByRole("status").filter({ hasText: unavailable }).waitFor();
      await page.waitForURL((url) => url.hash === "");
      assert.equal(new URL(page.url()).hash, "");
      assert(await page.locator("#login-password").isVisible());
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log(
      "Invitation malformed/empty/duplicate cleanup and unavailable-provider hints passed in zh-CN/en mobile.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
