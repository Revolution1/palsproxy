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
    const readLink = async () =>
      (await (await f.request(path + "/link", "alice")).json()).url as string;
    const readSubscription = async () =>
      await (await f.request(path, "alice")).json();
    const download = (url: string) =>
      f.request(new URL(url).pathname.replace("/api/v1", ""), "unknown");
    await page
      .getByText(
        en
          ? "Subscription created. Your default link is ready to copy and import into your client."
          : "订阅已创建，默认链接已准备好。点击复制后导入客户端。",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      await page
        .getByRole("tab", { name: en ? "Overview" : "概览", exact: true })
        .getAttribute("aria-selected"),
      "true",
    );
    await page.waitForLoadState("networkidle");
    const baseNodes = page.getByText(
      en ? "Base configuration nodes" : "基础配置节点",
      { exact: true },
    );
    await baseNodes.waitFor();
    assert.equal(
      await baseNodes.locator("..").locator("strong").innerText(),
      "1",
    );
    assert.equal(reads, 0, "opening overview does not read the secret link");
    assert.equal(
      listReads,
      0,
      "creation and detail do not fetch the subscription list",
    );
    const savedTime = (await readSubscription()).updated_at;
    assert.equal(
      await page.locator("time").innerText(),
      new Intl.DateTimeFormat(language, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(savedTime)),
    );
    const panel = page.getByRole("region", {
      name: en ? "Private subscription link" : "私密订阅链接",
      exact: true,
    });
    const show = panel.getByRole("button", {
      name: en ? "Show link" : "显示链接",
      exact: true,
    });
    const input = panel.getByRole("textbox", {
      name: en ? "Private subscription link" : "私密订阅链接",
      exact: true,
    });
    assert.equal(await input.count(), 0);
    const tabsRect = await page.getByRole("tablist").boundingBox();
    const panelRect = await panel.boundingBox();
    const recordRect = await page
      .locator(".resource-record-panel")
      .boundingBox();
    const cardsRect = await page.locator(".overview-grid").boundingBox();
    assert.ok(tabsRect && panelRect && recordRect && cardsRect);
    for (const tab of await page.getByRole("tab").all()) {
      const rect = await tab.boundingBox();
      assert.ok(
        rect &&
          rect.height <= 48 &&
          rect.y + rect.height <= tabsRect.y + tabsRect.height,
      );
    }
    assert.ok(
      panelRect.y >= tabsRect.y + tabsRect.height,
      "overview content never overlaps wrapped tabs",
    );
    assert.ok(
      Math.abs(recordRect.y - panelRect.y - panelRect.height - 24) <= 1,
    );
    assert.ok(
      Math.abs(cardsRect.y - recordRect.y - recordRect.height - 24) <= 1,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-overview-${language}.png`,
        ),
        fullPage: true,
      });
    const original = await readLink();
    await show.click();
    await input.waitFor();
    assert.equal(await input.inputValue(), original);
    assert.equal(reads, 1);
    await panel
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
        name: en ? "Copy subscription link" : "复制订阅链接",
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
    const reset = panel.getByRole("button", {
      name: en ? "Reset link" : "重置链接",
      exact: true,
    });
    await reset.click();
    const confirmation = page.getByRole("alertdialog");
    await confirmation
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true })
      .click();
    assert.equal(await readLink(), original);
    let failReset = true;
    await page.route(
      origin + "/api/v1" + path + "/link/reset",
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
    await reset.click();
    const confirm = confirmation.getByRole("button", {
      name: en ? "Confirm action" : "确认操作",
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
    await panel
      .getByRole("button", {
        name: en ? "Pause subscription" : "暂停订阅",
        exact: true,
      })
      .click();
    await confirm.click();
    await panel
      .getByRole("button", {
        name: en ? "Resume subscription" : "恢复订阅",
        exact: true,
      })
      .waitFor();
    assert.equal(await show.isDisabled(), true);
    assert.equal((await readSubscription()).status, "paused");
    assert.equal((await download(rotated)).status, 404);
    await panel
      .getByRole("button", {
        name: en ? "Resume subscription" : "恢复订阅",
        exact: true,
      })
      .click();
    await confirm.click();
    await panel
      .getByRole("button", {
        name: en ? "Pause subscription" : "暂停订阅",
        exact: true,
      })
      .waitFor();
    assert.equal(await readLink(), rotated);
    assert.equal((await download(rotated)).status, 200);
    await page
      .getByRole("button", {
        name: en ? "Add record" : "添加记录",
        exact: true,
      })
      .click();
    const cost = page.getByRole("spinbutton", {
      name: en ? "Monthly cost" : "月度成本",
      exact: true,
    });
    await cost.fill("39");
    await page
      .getByRole("button", {
        name: en ? "Save record" : "保存记录",
        exact: true,
      })
      .click();
    const editRecord = page.getByRole("button", {
      name: en ? "Edit record" : "编辑记录",
      exact: true,
    });
    await editRecord.waitFor();
    assert.equal((await readSubscription()).record.monthly_cost, 39);
    assert.equal(await readLink(), rotated);
    await editRecord.click();
    await cost.fill("99");
    await page
      .getByRole("button", {
        name: en ? "Cancel changes" : "取消修改",
        exact: true,
      })
      .click();
    assert.equal((await readSubscription()).record.monthly_cost, 39);
    await editRecord.click();
    await page
      .getByRole("button", {
        name: en ? "Clear record" : "清空记录",
        exact: true,
      })
      .click();
    assert.equal(
      (await readSubscription()).record.monthly_cost,
      39,
      "clearing a record only changes the draft",
    );
    await page
      .getByRole("button", {
        name: en ? "Save record" : "保存记录",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: en ? "Add record" : "添加记录",
        exact: true,
      })
      .waitFor();
    assert.equal((await readSubscription()).record, null);
    const current = await readSubscription();
    assert.equal(
      (
        await f.request(
          path + "/link/reset",
          "alice",
          "POST",
          {},
          { "If-Match": `"${current.revision}"` },
        )
      ).status,
      200,
    );
    await show.click();
    await page.waitForLoadState("networkidle");
    assert.equal(
      await input.count(),
      0,
      "stale page cannot disclose a link from a different revision",
    );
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
