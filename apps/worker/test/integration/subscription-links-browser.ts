import { activateWithKeyboard, assertAuditSurface, launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";


test("named links are managed independently through the real overview in both languages", async (t) => {
  const origin = "http://127.0.0.1:18817";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Link source",
      kind: "manual",
      nodes: [
        {
          name: "Test node",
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
    const result = await f.request("/subscriptions", "alice", "POST", {
      name: "Links " + language,
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    });
    assert.equal(result.status, 201);
    const sub = await result.json();
    const path = `/subscriptions/${sub.id}`;
    const context = await spaContext(browser, f, origin, language);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    let secrets = 0;
    page.on("request", (r: any) => {
      if (/\/(link|secret)$/.test(r.url())) secrets++;
    });
    await page.goto(origin + "/#/subscriptions/" + sub.id);
    await activateWithKeyboard(
      page.getByRole("button", {
        name: en ? "Manage links" : "管理订阅链接",
        exact: true,
      }),
    );
    const add = page.getByRole("button", {
      name: en ? "Add link" : "添加链接",
      exact: true,
    });
    await activateWithKeyboard(add);
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox").fill("Phone");
    await activateWithKeyboard(
      dialog.getByRole("button", { name: en ? "Save" : "保存", exact: true }),
    );
    await dialog.waitFor({ state: "hidden" });
    const phone = page.getByRole("listitem", { name: "Phone", exact: true });
    await phone.waitFor();
    await page.waitForLoadState("networkidle");
    assert.equal(secrets, 0);
    const links = await (await f.request(path + "/links", "alice")).json();
    assert.equal(links.items.length, 2);
    const link = links.items.find((item: any) => item.label === "Phone");
    const secret = async (suffix: string) =>
      (await (await f.request(path + suffix, "alice")).json()).url;
    const original = await secret("/link");
    const named = await secret(`/links/${link.id}/secret`);
    const download = async (url: string) =>
      (await f.request(new URL(url).pathname.replace("/api/v1", ""), "unknown"))
        .status;
    assert.equal(await download(named), 200);
    await activateWithKeyboard(
      phone.getByRole("button", {
        name: en ? "Disable link" : "停用链接",
        exact: true,
      }),
    );
    const confirm = page.getByRole("alertdialog");
    await activateWithKeyboard(
      confirm.getByRole("button", {
        name: en ? "Confirm action" : "确认操作",
        exact: true,
      }),
    );
    await confirm.waitFor({ state: "hidden" });
    await phone
      .getByRole("button", {
        name: en ? "Enable link" : "启用链接",
        exact: true,
      })
      .waitFor();
    assert.equal(
      await phone
        .getByRole("button", {
          name: en ? "Copy subscription link" : "复制订阅链接",
          exact: true,
        })
        .isDisabled(),
      true,
    );
    assert.equal(await download(named), 404);
    assert.equal(await download(original), 200);
    await activateWithKeyboard(
      phone.getByRole("button", {
        name: en ? "Rename" : "重命名",
        exact: true,
      }),
    );
    await dialog.getByRole("textbox").fill("Travel phone");
    await activateWithKeyboard(
      dialog.getByRole("button", { name: en ? "Save" : "保存", exact: true }),
    );
    await dialog.waitFor({ state: "hidden" });
    await page
      .getByRole("listitem", { name: "Travel phone", exact: true })
      .waitFor();
    await page.waitForLoadState("networkidle");
    assert.equal(secrets, 0);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-links-${language}.png`,
        ),
        fullPage: true,
      });
    // Cancel a dirty label change without writing and return focus to its opener.
    const renamed = page.getByRole("listitem", {
      name: "Travel phone",
      exact: true,
    });
    const rename = renamed.getByRole("button", {
      name: en ? "Rename" : "重命名",
      exact: true,
    });
    await activateWithKeyboard(rename);
    await dialog.getByRole("textbox").fill("Discarded name");
    await activateWithKeyboard(
      dialog.getByRole("button", { name: en ? "Cancel" : "取消", exact: true }),
    );
    await activateWithKeyboard(
      page
        .getByRole("alertdialog")
        .getByRole("button", {
          name: en ? "Discard and leave" : "放弃修改并离开",
          exact: true,
        }),
    );
    await dialog.waitFor({ state: "hidden" });
    await page.waitForFunction(
      (element: HTMLElement) => document.activeElement === element,
      await rename.elementHandle(),
    );
    assert.equal(
      (await (await f.request(path + "/links", "alice")).json()).items.find(
        (item: any) => item.id === link.id,
      ).label,
      "Travel phone",
    );
    await activateWithKeyboard(
      renamed.getByRole("button", {
        name: en ? "Enable link" : "启用链接",
        exact: true,
      }),
    );
    await activateWithKeyboard(
      confirm.getByRole("button", {
        name: en ? "Confirm action" : "确认操作",
        exact: true,
      }),
    );
    await confirm.waitFor({ state: "hidden" });
    await renamed
      .getByRole("button", {
        name: en ? "Disable link" : "停用链接",
        exact: true,
      })
      .waitFor();
    assert.equal(await download(named), 200);
    await activateWithKeyboard(
      renamed.getByRole("button", {
        name: en ? "Reset link" : "重置链接",
        exact: true,
      }),
    );
    await activateWithKeyboard(
      confirm.getByRole("button", {
        name: en ? "Confirm action" : "确认操作",
        exact: true,
      }),
    );
    await confirm.waitFor({ state: "hidden" });
    assert.equal(await download(named), 404);
    assert.equal(await download(original), 200);
    const current = await secret("/links/" + link.id + "/secret");
    assert.notEqual(current, named);
    assert.equal(await download(current), 200);
    await page.waitForLoadState("networkidle");
    await assertAuditSurface(page);
    await context.close();
  }
});
