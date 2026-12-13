import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("subscription menu supports cancel, independent duplication, pause/resume and confirmed deletion", async (t) => {
  const origin = "http://127.0.0.1:18823";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Actions source",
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
    const name = "Original " + language;
    const response = await f.request("/subscriptions", "alice", "POST", {
      name,
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    });
    assert.equal(response.status, 201);
    const original = await response.json();
    const link = async (id: string) =>
      (await (await f.request(`/subscriptions/${id}/link`, "alice")).json())
        .url;
    const originalURL = await link(original.id);
    const download = async (url: string) =>
      (await f.request(new URL(url).pathname.replace("/api/v1", ""), "unknown"))
        .status;
    const context = await spaContext(browser, f, origin, language);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    let writes = 0;
    page.on("request", (r: any) => {
      if (r.url().includes("/api/") && r.method() !== "GET") writes++;
    });
    await page.goto(origin + "/#/subscriptions");
    const actions = (title: string) =>
      page.getByRole("button", {
        name: en ? `Actions for ${title}` : `${title}的更多操作`,
        exact: true,
      });
    await actions(name).click();
    await page.getByRole("menu").waitFor();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-actions-menu-${language}.png`,
        ),
      });
    await page
      .getByRole("menuitem", {
        name: en ? "Duplicate subscription" : "复制为新订阅",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true })
      .click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(writes, 0);
    await actions(name).click();
    await page
      .getByRole("menuitem", {
        name: en ? "Duplicate subscription" : "复制为新订阅",
        exact: true,
      })
      .click();
    await dialog.getByRole("textbox").fill("Copy " + language);
    await dialog
      .getByRole("button", {
        name: en ? "Duplicate subscription" : "复制为新订阅",
        exact: true,
      })
      .click();
    try { await page.waitForURL(/#\/subscriptions\/[a-f0-9-]+$/); } catch (error) {
      console.log("clone diagnostic", page.url(), await page.getByRole("dialog").allTextContents(), await page.getByRole("alertdialog").allTextContents());
      throw error;
    }
    const id = page.url().split("/subscriptions/")[1];
    assert.notEqual(id, original.id);
    const copiedURL = await link(id);
    assert.notEqual(copiedURL, originalURL);
    assert.equal(await download(copiedURL), 200);
    await page.goto(origin + "/#/subscriptions");
    const copyName = "Copy " + language;
    await actions(copyName).click();
    await page
      .getByRole("menuitem", {
        name: en ? "Pause subscription" : "暂停订阅",
        exact: true,
      })
      .click();
    const confirm = page.getByRole("alertdialog");
    await confirm
      .getByRole("button", {
        name: en ? "Pause subscription" : "暂停订阅",
        exact: true,
      })
      .click();
    await confirm.waitFor({ state: "hidden" });
    assert.equal(await download(copiedURL), 404);
    assert.equal(await download(originalURL), 200);
    await actions(copyName).click();
    await page
      .getByRole("menuitem", {
        name: en ? "Resume subscription" : "恢复订阅",
        exact: true,
      })
      .click();
    await confirm
      .getByRole("button", {
        name: en ? "Resume subscription" : "恢复订阅",
        exact: true,
      })
      .click();
    await confirm.waitFor({ state: "hidden" });
    assert.equal(await download(copiedURL), 200);
    await actions(copyName).click();
    await page
      .getByRole("menuitem", {
        name: en ? "Delete subscription" : "删除订阅",
        exact: true,
      })
      .click();
    await confirm.waitFor();
    const beforeCancel = writes;
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-actions-delete-${language}.png`,
        ),
      });
    await confirm
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true })
      .click();
    await confirm.waitFor({ state: "hidden" });
    assert.equal(writes, beforeCancel);
    assert.equal(await download(copiedURL), 200);
    await actions(copyName).click();
    await page
      .getByRole("menuitem", {
        name: en ? "Delete subscription" : "删除订阅",
        exact: true,
      })
      .click();
    await confirm
      .getByRole("button", {
        name: en ? "Delete subscription" : "删除订阅",
        exact: true,
      })
      .click();
    await confirm.waitFor({ state: "hidden" });
    await actions(copyName).waitFor({ state: "hidden" });
    assert.equal(await download(copiedURL), 404);
    assert.equal(await download(originalURL), 200);
    assert.equal(
      (await f.request(`/sources/${source.id}`, "alice")).status,
      200,
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.waitForLoadState("networkidle");
    await context.close();
  }
});
