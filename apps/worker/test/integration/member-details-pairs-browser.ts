import { encode } from "fast-png";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("compare member details with demo using owner role on desktop and mobile", async (t) => {
  const output = process.env.PALSPROXY_SCREENSHOT_DIR;
  const demoURL = process.env.PALSPROXY_DEMO_URL;
  assert.ok(output && demoURL);
  const origin = "http://127.0.0.1:18842";
  const f = await circleFixture(t, { runtime: true, origin });
  await f.request("/me", "owner", "PATCH", { display_name: "Alex" });
  await f.request("/me", "bob", "PATCH", {
    display_name: "Sam",
    bio: "喜欢旅行，主要分享亚洲线路。",
    avatar_png: Buffer.from(encode({width: 2, height: 2, channels: 4, data: new Uint8Array([60,60,60,255,215,215,215,255,215,215,215,255,60,60,60,255])})).toString("base64"),
  });
  const response = await f.request("/sources", "bob", "POST", {
    name: "旅行订阅",
    kind: "manual",
    sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
    nodes: [
      {
        name: "Synthetic",
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic",
      },
    ],
  });
  assert.equal(response.status, 201);
  const groupName = "旅行伙伴";
  const group = await (await f.request("/groups", "owner", "POST", {name: groupName})).json();
  assert.equal((await f.request(`/groups/${group.id}/members`, "owner", "PUT", {member_ids: [f.ids.bob]}, {"If-Match": '"1"'})).status, 200);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const mobile of [false, true]) {
    const viewport = mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 1000 };
    const demo = await browser.newContext({ viewport });
    const live = await spaContext(browser, f, origin, "zh-CN", "owner");
    for (const [index, context] of [demo, live].entries()) {
      const page = await context.newPage();
      await page.setViewportSize(viewport);
      await page.goto((index ? origin : demoURL) + "/#/circle");
      const member = page
        .locator("article")
        .filter({
          has: page.getByRole("heading", { name: "Sam", exact: true }),
        });
      await member
        .getByRole("button", {
          name: index ? "查看资料与分享" : "查看成员",
          exact: true,
        })
        .click();
      await page.getByRole("dialog", { name: "Sam", exact: true }).waitFor();
      await page.waitForLoadState("networkidle");
      await page.screenshot({
        path: resolve(
          output,
          `member-details-pair-${index ? "live" : "demo"}-${mobile ? "mobile" : "desktop"}.png`,
        ),
        animations: "disabled",
      });
      await context.close();
    }
  }
});
