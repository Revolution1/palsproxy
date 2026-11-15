import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import { SubscriptionLinksService } from "../../src/services/subscription-links.ts";
import { digest } from "../../src/services/setup.ts";

test("a concurrent final link preserves the name draft and explains capacity in both languages", async (t) => {
  const origin = "http://127.0.0.1:18834";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const service = new SubscriptionLinksService(f.env, {
    kind: "session",
    id: f.ids.alice,
    role: "member",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: Math.floor(Date.now() / 1000),
  });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Capacity source",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic",
        },
      ],
    })
  ).json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en";
    const sub = await (
      await f.request("/subscriptions", "alice", "POST", {
        name: "Link capacity",
        target: "clash-meta",
        inputs: [
          { source_id: source.id, required: true, selector: { mode: "all" } },
        ],
      })
    ).json();
    // Use the real application service to prepare capacity without consuming HTTP rate limits.
    for (let index = 0; index < 48; index++)
      await service.create(
        sub.id,
        index + 1,
        { label: `Device ${index + 1}` },
        crypto.randomUUID(),
      );
    const context = await spaContext(browser, f, origin, language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(origin + "/#/subscriptions/" + sub.id);
    await page
      .getByRole("button", {
        name: en ? "Manage links" : "管理订阅链接",
        exact: true,
      })
      .click();
    const add = page.getByRole("button", {
      name: en ? "Add link" : "添加链接",
      exact: true,
    });
    await add.click();
    const dialog = page.getByRole("dialog");
    const input = dialog.getByRole("textbox");
    await input.fill("My unsaved phone");
    await service.create(
      sub.id,
      49,
      { label: "Other session" },
      crypto.randomUUID(),
    );
    const save = dialog.getByRole("button", {
      name: en ? "Save" : "保存",
      exact: true,
    });
    await save.click();
    await dialog
      .getByRole("status")
      .filter({ hasText: en ? "Link limit reached" : "链接数量已达上限" })
      .waitFor();
    assert.equal(await input.inputValue(), "My unsaved phone");
    assert.equal(
      await dialog
        .getByRole("button", {
          name: en ? "Load latest content" : "加载最新内容",
          exact: true,
        })
        .count(),
      0,
    );
    assert.equal(await save.isDisabled(), true);
    assert.equal((await service.list(sub.id)).items.length, 50);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-link-capacity-${language}.png`,
        ),
        animations: "disabled",
      });
    await dialog
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", {
        name: en ? "Discard and leave" : "放弃修改并离开",
        exact: true,
      })
      .click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await add.isDisabled(), true);
    const device = page.getByRole("listitem", {
      name: "Device 1",
      exact: true,
    });
    await device
      .getByRole("button", { name: en ? "Rename" : "重命名", exact: true })
      .click();
    await input.fill("Reused device");
    await save.click();
    await dialog.waitFor({ state: "hidden" });
    await page
      .getByRole("listitem", { name: "Reused device", exact: true })
      .waitFor();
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
