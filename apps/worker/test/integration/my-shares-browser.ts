import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("my shares records and stop-sharing flow preserve drafts, retry and revoke existing links", async (t) => {
  const origin = "http://127.0.0.1:18852";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const created = await f.request("/sources", "owner", "POST", {
      name: "我分享的备用线路",
      kind: "manual",
      distribution: en
        ? { enabled: true, max_unique_ips: 1, window_seconds: 21600 }
        : undefined,
      sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
      record: {
        monthly_cost: 60,
        currency: "USD",
        monthly_traffic_gb: 150,
        notes: "Record only",
      },
      nodes: [
        {
          name: "Travel node",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic-shares-" + lang,
        },
      ],
    });
    assert.equal(created.status, 201, await created.clone().text());
    const source = await created.json();
    const subscription = await f.request("/subscriptions", "bob", "POST", {
      name: "Travel subscription",
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    });
    assert.equal(subscription.status, 201);
    const sub = await subscription.json();
    const link = await (
      await f.request(`/subscriptions/${sub.id}/link`, "bob")
    ).json();
    let download = new URL(link.url).pathname.replace("/api/v1", "");
    assert.equal((await f.request(download, "none")).status, 200);
    const context = await spaContext(browser, f, origin, lang, "owner");
    const page = await context.newPage();
    let overviewRequests = 0;
    let memberRequests = 0;
    await page.route(
      origin + `/api/v1/sources/${source.id}/usage*`,
      async (route: any) => {
        memberRequests++;
        if (memberRequests === 1) return route.abort("failed");
        return route.fallback();
      },
    );
    await page.route(
      origin + "/api/v1/source-usage/summaries",
      async (route: any) => {
        overviewRequests++;
        if (overviewRequests === 1) return route.abort("failed");
        return route.fallback();
      },
    );
    await page.goto(origin + "/#/circle?tab=shares");
    const card = page.locator("article").filter({
      has: page.getByRole("heading", { name: source.name, exact: true }),
    });
    await card.waitFor();
    await page.getByRole("alert").waitFor();
    assert.equal(
      await card
        .getByText(en ? "Currently bound" : "当前已绑定", { exact: true })
        .count(),
      0,
    );
    await page
      .getByRole("button", {
        name: en ? "Check again" : "重新检查",
        exact: true,
      })
      .click();
    await card
      .getByText(en ? "Currently bound" : "当前已绑定", { exact: true })
      .waitFor();
    assert.equal(overviewRequests, 2);
    if (en)
      await card.getByText("New IP budget full", { exact: true }).waitFor();
    assert.equal(
      await card
        .getByText(en ? "No delivery recorded" : "暂无分发记录", {
          exact: true,
        })
        .count(),
      0,
    );
    assert.ok((await card.innerText()).includes("60 USD"));
    assert.ok((await card.innerText()).includes("150 GB"));
    assert.equal(
      memberRequests,
      0,
      "summary cards must not fetch every member list",
    );
    const members = card.getByRole("button", {
      name: en ? "Member usage" : "成员使用明细",
      exact: true,
    });
    const usageDrawer = page.getByRole("dialog", {name:en ? "Member usage" : "成员使用明细",exact:true});
    await members.click();
    await usageDrawer.getByRole("alert").waitFor();
    await usageDrawer
      .getByRole("button", {
        name: en ? "Check again" : "重新检查",
        exact: true,
      })
      .click();
    await usageDrawer.getByRole("table").waitFor();
    assert.equal(memberRequests, 2);
    await usageDrawer.waitFor();
    const memberButton = usageDrawer.getByRole("button", { name: "bob", exact: true });
    await memberButton.click();
    const profile = page.getByRole("dialog",{name:"bob",exact:true});
    await profile.getByRole("heading", { name: "bob", exact: true }).waitFor();
    await profile
      .getByRole("heading", {
        name: en ? "Shares visible to you" : "对你可见的分享",
        exact: true,
      })
      .waitFor();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `my-shares-member-${lang}.png`,
        ),
        animations: "disabled",
      });
    await page.keyboard.press("Escape");
    await profile.waitFor({ state: "hidden" });
    await page.waitForFunction(
      () =>
        document.activeElement?.tagName === "BUTTON" &&
        document.activeElement.textContent === "bob",
    );
    assert.equal(
      await memberButton.evaluate(
        (el: HTMLElement) => el === document.activeElement,
      ),
      true,
    );
    assert.ok((await usageDrawer.getByRole("table").innerText()).includes("bob"));
    await page.keyboard.press("Escape");
    await usageDrawer.waitFor({state:"hidden"});
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-haspopup") === "dialog");
    assert.ok(await members.evaluate((el:HTMLElement) => el === document.activeElement));
    await members.click();
    await usageDrawer.getByRole("table").waitFor();
    await page.waitForFunction(
      () => {
        const drawer = document.querySelector(".source-usage");
        return drawer && getComputedStyle(drawer).transform === "none" && !drawer.querySelector("button:disabled");
      },
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `my-shares-${lang}.png`,
        ),
        animations: "disabled",
        fullPage: true,
      });
    if (
      !en &&
      process.env.PALSPROXY_DEMO_URL &&
      process.env.PALSPROXY_SCREENSHOT_DIR
    ) {
      for (const mobile of [false, true]) {
        const viewport = mobile
          ? { width: 390, height: 844 }
          : { width: 1440, height: 1000 };
        await page.setViewportSize(viewport);
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `my-shares-pair-live-${mobile ? "mobile" : "desktop"}.png`,
          ),
          animations: "disabled",
          fullPage: true,
        });
        const demo = await browser.newContext({ viewport });
        const demoPage = await demo.newPage();
        await demoPage.goto(
          process.env.PALSPROXY_DEMO_URL + "/#/circle?tab=shares",
        );
        await demoPage
          .getByRole("heading", { name: "我分享的备用线路", exact: true })
          .waitFor();
        await demoPage.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `my-shares-pair-demo-${mobile ? "mobile" : "desktop"}.png`,
          ),
          animations: "disabled",
          fullPage: true,
        });
        await demo.close();
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
    const bobRow = usageDrawer
      .getByRole("row")
      .filter({ has: page.getByRole("button", { name: "bob", exact: true }) });
    await bobRow
      .getByRole("button", {
        name: en ? "Stop sharing with member" : "停止向此人分享",
        exact: true,
      })
      .click();
    const memberConfirm = page.getByRole("dialog").filter({has:page.getByRole("button",{name:en ? "Save sharing settings" : "保存分享设置",exact:true})});
    await memberConfirm
      .getByRole("button", {
        name: en ? "Save sharing settings" : "保存分享设置",
        exact: true,
      })
      .waitFor();
    await page.keyboard.press("Escape");
    await memberConfirm.waitFor({ state: "hidden" });
    assert.equal((await f.request(download, "none")).status, 200);
    const other = await (
      await f.request("/subscriptions", "alice", "POST", {
        name: "Other member",
        target: "clash-meta",
        inputs: [
          { source_id: source.id, required: true, selector: { mode: "all" } },
        ],
      })
    ).json();
    const otherLink = await (
      await f.request("/subscriptions/" + other.id + "/link", "alice")
    ).json();
    const otherDownload = new URL(otherLink.url).pathname.replace(
      "/api/v1",
      "",
    );
    assert.equal((await f.request(otherDownload, "none")).status, 200);
    await bobRow
      .getByRole("button", {
        name: en ? "Stop sharing with member" : "停止向此人分享",
        exact: true,
      })
      .click();
    await memberConfirm
      .getByRole("button", {
        name: en ? "Save sharing settings" : "保存分享设置",
        exact: true,
      })
      .click();
    await memberConfirm.waitFor({ state: "hidden" });
    await bobRow
      .getByText(en ? "Excluded" : "已排除", { exact: true })
      .waitFor();
    assert.equal((await f.request(download, "none")).status, 409);
    assert.equal((await f.request(otherDownload, "none")).status, 200);
    if (process.env.PALSPROXY_SCREENSHOT_DIR) await page.screenshot({ path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `my-shares-excluded-${lang}.png`), animations: "disabled", fullPage: true });
    await page.keyboard.press("Escape");
    await usageDrawer.waitFor({state:"hidden"});
    download = otherDownload;
    await card
      .getByRole("button", {
        name: en ? "Stop sharing" : "停止分享",
        exact: true,
      })
      .click();
    const modal = page.getByRole("dialog");
    const save = modal.getByRole("button", {
      name: en ? "Save sharing settings" : "保存分享设置",
      exact: true,
    });
    await save.waitFor();
    await page.keyboard.press("Escape");
    await modal.waitFor({ state: "hidden" });
    assert.equal((await f.request(download, "none")).status, 200);
    await card
      .getByRole("button", {
        name: en ? "Stop sharing" : "停止分享",
        exact: true,
      })
      .click();
    await save.waitFor();
    const path = origin + `/api/v1/sources/${source.id}/sharing`;
    await page.route(path, (route: any) => route.abort("failed"));
    await save.click();
    await modal.getByRole("alert").waitFor();
    assert.equal(
      (await f.request("/sources/" + source.id, "alice")).status,
      200,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `my-shares-stop-retry-${lang}.png`,
        ),
        animations: "disabled",
      });
    await page.unroute(path);
    await save.click();
    await modal.waitFor({ state: "hidden" });
    await card.waitFor({ state: "hidden" });
    const current = await (
      await f.request("/sources/" + source.id, "owner")
    ).json();
    assert.equal(current.sharing.visibility, "private");
    assert.equal(current.record.monthly_cost, 60);
    assert.equal(current.nodes.length, 1);
    assert.equal(
      (
        await f.request(download, "none", "GET", undefined, {
          "If-None-Match": '"old"',
        })
      ).status,
      409,
    );
    await context.close();
  }
});
