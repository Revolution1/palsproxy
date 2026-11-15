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
  const page = await browser.newPage({ locale: "zh-CN" });
  const errors = [];
  let writes = 0;
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (
      request.url().includes("/api/v1/") &&
      !["GET", "HEAD"].includes(request.method())
    )
      writes++;
  });
  const abandon = async () => {
    await page
      .getByRole("button", { name: "放弃修改并离开", exact: true })
      .click();
  };
  const sources = () =>
    page
      .getByRole("navigation", { name: "主导航", exact: true })
      .getByRole("link", { name: "来源库", exact: true })
      .click();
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
    const baseline = writes;
    await page.goto(origin + "/#/settings/account");
    await page.locator("#display-name").fill("未保存昵称");
    await page.getByRole("button", { name: "退出登录", exact: true }).click();
    await page.getByRole("alertdialog").waitFor();
    await page.getByRole("button", { name: "继续编辑", exact: true }).click();
    assert.equal(
      await page.locator("#display-name").inputValue(),
      "未保存昵称",
    );
    await sources();
    await abandon();
    await page.waitForURL("**/#/sources");
    await page.goto(origin + "/#/admin/site");
    const siteName = page.locator("#site-name");
    const initial = await siteName.inputValue();
    await siteName.fill("未保存站点");
    await page.getByRole("button", { name: "取消修改", exact: true }).click();
    assert.equal(await siteName.inputValue(), initial);
    await siteName.fill("未保存站点");
    await page.getByRole("link", { name: "返回个人空间", exact: true }).click();
    await abandon();
    await page.waitForURL("**/#/subscriptions");
    await page.goto(origin + "/#/automation");
    await page.getByRole("button", { name: "创建密钥", exact: true }).click();
    await page.locator("#key-name").fill("未保存工具密钥");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "关闭", exact: true })
      .click();
    await page.getByRole("alertdialog").waitFor();
    await page.getByRole("button", { name: "继续编辑", exact: true }).click();
    assert.equal(
      await page.locator("#key-name").inputValue(),
      "未保存工具密钥",
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "关闭", exact: true })
      .click();
    await abandon();
    await page.goto(origin + "/#/circle?tab=groups");
    await page
      .getByRole("textbox", { name: "分组名称", exact: true })
      .fill("未保存分组");
    await sources();
    await abandon();
    await page.waitForURL("**/#/sources");
    assert.equal(writes, baseline);
    assert.deepEqual(errors, []);
    console.log(
      "PASS account logout/profile, site cancel/navigation, API key dialog and group draft protection with zero writes",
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
