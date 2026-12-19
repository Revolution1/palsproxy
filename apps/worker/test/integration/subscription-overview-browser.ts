import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("created subscriptions open overview; link disclosure, QR, reset and pause use real authorization", async (t) => {
  const origin = "http://127.0.0.1:18814";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const response = await f.request("/sources", "alice", "POST", {
    name: "Overview source",
    kind: "manual",
    nodes: [
      {
        name: "Overview node",
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic-overview",
      },
    ],
  });
  assert.equal(response.status, 201);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en";
    const context = await spaContext(browser, f, origin, language);
    await context.addInitScript(() =>
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async () => {
            throw new Error("synthetic clipboard denial");
          },
        },
      }),
    );
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    let reads = 0;
    let listReads = 0;
    const external: string[] = [];
    page.on("request", (request: any) => {
      if (
        request.method() === "GET" &&
        request.url() === origin + "/api/v1/subscriptions"
      )
        listReads++;
      if (
        request.method() === "GET" &&
        /\/subscriptions\/[^/]+\/link$/.test(request.url())
      )
        reads++;
      if (!request.url().startsWith(origin)) external.push(request.url());
    });
    await page.goto(origin + "/#/subscriptions/new");
    await page
      .getByRole("textbox", {
        name: en ? "Subscription name" : "订阅名称",
        exact: true,
      })
      .fill("Overview " + language);
    await page.getByRole("checkbox", { name: /Overview source/ }).check();
    await page
      .getByRole("button", {
        name: en ? "Create subscription" : "创建订阅",
        exact: true,
      })
      .click();
    await page.waitForURL(/#\/subscriptions\/[a-f0-9-]+$/);
    const id = page.url().split("/subscriptions/")[1];
    const path = "/subscriptions/" + id;
    const readLink = async () => {
      const { url } = await (await f.request(path + "/link", "alice")).json();
      const link = new URL(url);
      link.searchParams.set("target", "clash-meta");
      return link.toString();
    };
    const readSubscription = async () =>
      await (await f.request(path, "alice")).json();
    const download = (value: string) => {
      const url = new URL(value);
      return f.request(
        url.pathname.replace("/api/v1", "") + url.search,
        "unknown",
      );
    };
    await page
      .getByText(
        en
          ? "Subscription created. Your default link is ready to copy and import into your client."
          : "订阅已创建，默认链接已准备好。点击复制后导入客户端。",
        { exact: true },
      )
      .waitFor();
    await page.waitForLoadState("networkidle");
    assert.equal(await page.getByRole("tablist").count(), 0);
    await page
      .getByText(en ? "1 node selected" : "已选 1 个节点", { exact: true })
      .waitFor();
    assert.equal(reads, 0, "opening overview does not read the secret link");
    assert.equal(
      listReads,
      0,
      "creation and detail do not fetch the subscription list",
    );
    const panel = page.getByRole("region", {
      name: en ? "Private subscription link" : "私密订阅链接",
      exact: true,
    });
    const show = page.getByRole("menuitem", {
      name: en ? "Show link" : "显示链接",
      exact: true,
    });
    const disclosure = page.getByRole("dialog", {
      name: en ? "Private subscription link" : "私密订阅链接",
      exact: true,
    });
    const input = disclosure.getByRole("textbox", {
      name: en ? "Private subscription link" : "私密订阅链接",
      exact: true,
    });
    assert.equal(await input.count(), 0);
    const copy = panel.getByRole("button", { name: /Mihomo/ });
    const sourceName = page
      .locator("#subscription-inputs")
      .getByText(/Overview source/)
      .filter({ visible: true })
      .first();
    const copyBox = await copy.boundingBox();
    assert.ok(
      copyBox && copyBox.y + copyBox.height < page.viewportSize().height,
    );
    assert.ok((await sourceName.boundingBox()).y > copyBox.y);
    assert.equal(await show.count(), 0);
    const more = panel.getByRole("button", {
      name: en ? "More actions" : "更多操作",
      exact: true,
    });
    const expand = async () => {
      if (!(await page.getByRole("menu").isVisible())) await more.click();
    };
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-overview-${language}.png`,
        ),
        fullPage: true,
      });
    const original = await readLink();
    await expand();
    await show.click();
    await input.waitFor();
    assert.equal(await input.inputValue(), original);
    assert.equal(reads, 1);
    await disclosure
      .getByRole("button", { name: en ? "Hide link" : "隐藏链接", exact: true })
      .click();
    assert.equal(await input.count(), 0);
    await panel
      .getByRole("button", {
        name: en ? "Subscription QR code" : "订阅二维码",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .locator("svg")
      .filter({ has: page.locator("title") })
      .waitFor();
    assert.equal(reads, 2);
    await dialog
      .getByRole("button", { name: en ? "Close" : "关闭", exact: true })
      .click();
    assert.equal(await dialog.count(), 0);
    assert.equal(await input.count(), 0);
    await panel
      .getByRole("button", {
        name: en ? "Copy Mihomo link" : "复制 Mihomo 链接",
        exact: true,
      })
      .click();
    await input.waitFor();
    assert.equal(
      await input.inputValue(),
      original,
      "clipboard denial keeps a manually copyable link",
    );
    assert.equal(reads, 3);
    await page.keyboard.press("Escape");
    await disclosure.waitFor({ state: "hidden" });
    assert.equal(await page.locator("input[readonly]").count(), 0);
    const reset = page.getByRole("menuitem", {
      name: en ? "Reset access credentials" : "重置访问凭证",
      exact: true,
    });
    await expand();
    await reset.click();
    const confirmation = page.getByRole("alertdialog");
    await confirmation
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true })
      .click();
    await confirmation.waitFor({state:"hidden"});
    assert.equal(await readLink(), original);
    let failReset = true;
    await page.route(
      origin + "/api/v1" + path + "/credentials/reset",
      async (route: any) => {
        if (failReset) {
          failReset = false;
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              error: { code: "request_failed", message: "Synthetic failure" },
            }),
          });
        } else await route.fallback();
      },
    );
    await expand();
    await reset.click();
    const confirm = confirmation.getByRole("button", {
      name: en ? "Reset access credentials" : "重置访问凭证",
      exact: true,
    });
    await confirm.click();
    await confirmation.getByRole("alert").waitFor();
    assert.equal(await readLink(), original);
    await confirm.click();
    await confirmation.waitFor({ state: "hidden" });
    await input.waitFor({ state: "hidden" });
    const rotated = await readLink();
    assert.notEqual(rotated, original);
    assert.equal((await download(original)).status, 404);
    assert.equal((await download(rotated)).status, 200);
    await expand();
    await page
      .getByRole("menuitem", {
        name: en ? "Pause subscription" : "暂停订阅",
        exact: true,
      })
      .click();
    await confirmation
      .getByRole("button", {
        name: en ? "Pause subscription" : "暂停订阅",
        exact: true,
      })
      .click();
    await panel
      .getByRole("button", {
        name: en ? "Resume subscription" : "恢复订阅",
        exact: true,
      })
      .waitFor();
    await expand();
    assert.equal(await show.isDisabled(), true);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator('.resource-page > .page-heading [data-slot="badge"]').getAttribute("data-variant"), "warning");
    assert.equal((await readSubscription()).status, "paused");
    assert.equal((await download(rotated)).status, 404);
    await panel
      .getByRole("button", {
        name: en ? "Resume subscription" : "恢复订阅",
        exact: true,
      })
      .click();
    await confirmation
      .getByRole("button", {
        name: en ? "Resume subscription" : "恢复订阅",
        exact: true,
      })
      .click();
    await expand();
    await page
      .getByRole("menuitem", {
        name: en ? "Pause subscription" : "暂停订阅",
        exact: true,
      })
      .waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("menu").waitFor({ state: "hidden" });
    assert.equal(await readLink(), rotated);
    assert.equal(await page.locator('.resource-page > .page-heading [data-slot="badge"]').getAttribute("data-variant"), "success");
    assert.equal((await download(rotated)).status, 200);
    assert.equal(
      await page
        .getByRole("button", {
          name: en ? "Add record" : "添加记录",
          exact: true,
        })
        .count(),
      0,
    );
    assert.equal((await readSubscription()).record, null);
    const current = await readSubscription();
    assert.equal(
      (
        await f.request(
          path + "/credentials/reset",
          "alice",
          "POST",
          {},
          { "If-Match": `"${current.revision}"` },
        )
      ).status,
      200,
    );
    // Stale link reads invalidate the detail query. Wait for the new revision
    // to replace the trigger before trying to open the new menu.
    const previousTrigger = await more.elementHandle();
    await expand();
    // The outdated disclosure must refresh the subscription before retrying.
    // networkidle can already be satisfied before the button starts its request.
    const previousButton = await show.elementHandle();
    const refreshed = page.waitForResponse(origin + "/api/v1" + path);
    await show.click();
    assert.equal((await refreshed).status(), 200);
    await previousButton.waitForElementState("hidden");
    await page.waitForFunction(
      (trigger: HTMLElement) => !trigger.isConnected,
      previousTrigger,
    );
    assert.equal(
      await input.count(),
      0,
      "stale page cannot disclose a link from a different revision",
    );
    await expand();
    await show.click();
    await input.waitFor();
    assert.equal(await input.inputValue(), await readLink());
    assert.deepEqual(
      external,
      [],
      "QR rendering never sends the link to another service",
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.waitForLoadState("networkidle");
    await context.close();
  }
});
