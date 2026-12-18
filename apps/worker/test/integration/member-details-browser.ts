import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("member drawer preserves directory focus, shows only visible shares and leads to subscription creation", async (t) => {
  const origin = "http://127.0.0.1:18841";
  const f = await circleFixture(t, { runtime: true, origin });
  await f.request("/me", "bob", "PATCH", {
    display_name: "bob",
    bio: "Travel connections for friends.",
  });
  const sources = [];
  for (const visible of [true, false]) {
    const response = await f.request("/sources", "bob", "POST", {
      name: visible ? "Travel source" : "Private source",
      kind: "manual",
      sharing: {
        visibility: visible ? "circle" : "private",
        groups: [],
        excluded_member_ids: [],
      },
      nodes: [
        {
          name: "Synthetic node",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic",
        },
      ],
    });
    assert.equal(response.status, 201);
    sources.push(await response.json());
  }
  const groupName = "Travel friends";
  const group = await (await f.request("/groups", "alice", "POST", {name: groupName})).json();
  assert.equal((await f.request(`/groups/${group.id}/members`, "alice", "PUT", {member_ids: [f.ids.bob]}, {"If-Match": '"1"'})).status, 200);
  const longGroup = await (await f.request("/groups", "alice", "POST", {name: "Travel".repeat(13)})).json();
  assert.equal((await f.request(`/groups/${longGroup.id}/members`, "alice", "PUT", {member_ids: [f.ids.bob]}, {"If-Match": '"1"'})).status, 200);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en";
    const context = await spaContext(browser, f, origin, language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(origin + "/#/circle?q=bob");
    const trigger = page.getByRole("button", {
      name: en ? "View profile & shares" : "查看资料与分享",
      exact: true,
    });
    await page.getByRole("list", {name: en ? "Member groups" : "成员分组", exact: true}).getByText(groupName, {exact: true}).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.equal(await page.getByText("Travel".repeat(13), {exact: true}).evaluate((element: HTMLElement) => element.scrollWidth <= element.clientWidth), true);
    await page.getByText(en ? "1 share visible to you" : "1 份对你可见的分享", {exact: true}).waitFor();
    let failShares = true;
    await page.route(origin + "/api/v1/sources*", async (route: any) => {
      if (new URL(route.request().url()).searchParams.get("owner_id") === f.ids.bob && failShares) {
        failShares = false;
        return route.abort("failed");
      }
      return route.fallback();
    });
    await trigger.click();
    const drawer = page.getByRole("dialog", { name: "bob", exact: true });
    await drawer.getByRole("alert").waitFor();
    assert.equal(await drawer.getByText(en ? "This member has no sources visible to you." : "这位成员暂时没有对你可见的来源。", { exact: true }).count(), 0);
    await drawer.getByRole("button", {name: en ? "Check again" : "重新检查", exact: true}).click();
    await drawer.getByText("Travel source", { exact: true }).waitFor();
    await drawer.getByText(en ? "1 node" : "1 个节点", { exact: true }).waitFor();
    await drawer.getByText(en ? "1 share visible to you" : "1 份对你可见的分享", {exact: true}).waitFor();
    await drawer.getByRole("list", {name: en ? "Member groups" : "成员分组", exact: true}).getByText(groupName, {exact: true}).waitFor();
    assert.equal(
      await drawer.getByText("Private source", { exact: true }).count(),
      0,
    );
    assert.equal(
      await drawer
        .getByText("Travel connections for friends.", { exact: true })
        .count(),
      1,
    );
    assert.equal(
      await drawer.getByText("bob@example.invalid", { exact: true }).count(),
      0,
    );
    await page.waitForLoadState("networkidle");
    assert.equal(await drawer.getByText("Travel".repeat(13), {exact: true}).evaluate((element: HTMLElement) => element.scrollWidth <= element.clientWidth), true);
    const box = await drawer.boundingBox();
    assert.ok(box);
    assert.equal(Math.round(box.x + box.width), en ? 390 : 1440);
    if (en) assert.equal(Math.round(box.width), 390);
    assert.equal(
      await drawer.evaluate(
        (element: HTMLElement) => element.scrollWidth <= element.clientWidth,
      ),
      true,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `member-drawer-${language}.png`,
        ),
        animations: "disabled",
      });
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "detached" });
    await page.waitForFunction(
      (label: string) =>
        document.activeElement?.tagName === "BUTTON" &&
        document.activeElement.textContent?.trim() === label,
      en ? "View profile & shares" : "查看资料与分享",
    );
    assert.equal(
      await trigger.evaluate(
        (element: HTMLElement) => element === document.activeElement,
      ),
      true,
    );
    await trigger.click();
    await drawer
      .getByRole("link", { name: en ? "View source" : "查看来源", exact: true })
      .click();
    await page.waitForURL(origin + "/#/sources/" + sources[0].id);
    await page
      .getByRole("heading", { name: "Travel source", exact: true })
      .waitFor();
    await page.waitForLoadState("networkidle");
    await page.goBack();
    await page.waitForURL(origin + "/#/circle?q=bob");
    await trigger.click();
    await drawer
      .getByRole("link", {
        name: en ? "Use in subscription" : "用于订阅",
        exact: true,
      })
      .click();
    await page.waitForURL(
      origin + "/#/subscriptions/new?source=" + sources[0].id,
    );
    await page
      .getByRole("heading", {
        name: en ? "Create subscription" : "创建订阅",
        exact: true,
      })
      .waitFor();
    assert.equal(
      (await (await f.request("/subscriptions", "alice")).json()).items.length,
      0,
    );
    await page.goto(origin + "/#/circle?q=admin");
    await trigger.click();
    await page
      .getByRole("dialog", { name: "admin", exact: true })
      .getByText(
        en
          ? "This member has no sources visible to you."
          : "这位成员暂时没有对你可见的来源。",
        { exact: true },
      )
      .waitFor();
    await page
      .getByRole("button", { name: en ? "Close" : "关闭", exact: true })
      .click();
    await page.waitForLoadState("networkidle");
    await context.close();
  }
});
