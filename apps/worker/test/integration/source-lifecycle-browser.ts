import {activateWithKeyboard,assertAuditSurface} from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("source lifecycle confirms impact, cancels without writes, handles conflicts, preserves pauses and deletes in Chinese desktop / English mobile", async (t) => {
  const origin = "http://127.0.0.1:18792",
    f = await circleFixture(t, { runtime: true, origin, ipMode: "local" }),
    browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const created = await f.request("/sources", "alice", "POST", {
      name: "Lifecycle " + lang,
      kind: "manual",
      sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
      nodes: [
        {
          name: "Synthetic node",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          password: "synthetic-lifecycle-browser-" + lang,
          cipher: "aes-128-gcm",
        },
      ],
    });
    assert.equal(created.status, 201);
    const source = await created.json();
    let bobId = "";
    for (const who of ["alice", "bob"]) {
      const r = await f.request("/subscriptions", who, "POST", {
        name:
          who === "alice"
            ? "My visible subscription"
            : "Private Bob subscription",
        target: "clash-meta",
        inputs: [
          { source_id: source.id, required: true, selector: { mode: "all" } },
        ],
      });
      assert.equal(r.status, 201);
      const sub = await r.json();
      if (who === "bob") bobId = sub.id;
    }
    const context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors: string[] = [],
      writes: string[] = [];
    page.on("pageerror", (e: Error) => errors.push(e.message));
    page.on("request", (req: any) => {
      if (req.method() === "PUT" && req.url().endsWith("/lifecycle"))
        writes.push(req.url());
    });
    await page.goto(origin + "/#/sources/" + source.id);
    const open = async (name: string) => {
      await activateWithKeyboard(page.getByRole("button", { name, exact: true }));
      const dialog = page.getByRole("alertdialog");
      await dialog
        .getByText("My visible subscription", { exact: true })
        .waitFor();
      assert.ok(
        !(await dialog.innerText()).includes("Private Bob subscription"),
      );
      // Review the completed impact snapshot before changing dependencies externally.
      await dialog.getByRole("button", {name:en?"Confirm action":"确认操作",exact:true})
        .and(page.locator(':not(:disabled)')).waitFor();
      return dialog;
    };
    const confirm = async (dialog: any) => {
      await activateWithKeyboard(dialog
        .getByRole("button", {
          name: en ? "Confirm action" : "确认操作",
          exact: true,
        }));
    };
    let dialog = await open(en ? "Pause distribution" : "暂停分发");
    await activateWithKeyboard(dialog
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true }));
    assert.equal(writes.length, 0);
    dialog = await open(en ? "Pause distribution" : "暂停分发");
    await confirm(dialog);
    await page
      .getByText(en ? "Distribution paused" : "分发已暂停", { exact: true })
      .waitFor();
    assert.equal(
      await page
        .getByRole("button", {
          name: en ? "Use in subscription" : "用于订阅",
          exact: true,
        })
        .isEnabled(),
      false,
    );
    dialog = await open(en ? "Resume distribution" : "恢复分发");
    assert.equal(
      (
        await f.request(
          "/subscriptions/" + bobId + "/status",
          "bob",
          "PUT",
          { status: "paused" },
          { "If-Match": '"1"' },
        )
      ).status,
      200,
    );
    await confirm(dialog);
    await dialog
      .getByRole("button", {
        name: en ? "Review current impact" : "重新核对影响",
        exact: true,
      })
      .waitFor();
    assert.equal(
      (await (await f.request("/sources/" + source.id, "alice")).json())
        .distribution_paused,
      true,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-lifecycle-conflict-${lang}.png`,
        ),
        fullPage: false,
      });
    await activateWithKeyboard(dialog
      .getByRole("button", {
        name: en ? "Review current impact" : "重新核对影响",
        exact: true,
      }));
    await dialog
      .getByText(
        en
          ? "Affects 1 active and 1 paused subscriptions across 2 members."
          : "影响 2 位成员的 1 份启用订阅、1 份暂停订阅。",
        { exact: true },
      )
      .waitFor();
    await page.waitForFunction(
      (label: string) =>
        Array.from(
          document.querySelectorAll<HTMLButtonElement>(
            '[role="alertdialog"] button',
          ),
        ).some(
          (button) => button.textContent?.trim() === label && !button.disabled,
        ),
      en ? "Confirm action" : "确认操作",
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-lifecycle-impact-${lang}.png`,
        ),
        fullPage: false,
      });
    await confirm(dialog);
    await page
      .getByRole("button", {
        name: en ? "Pause distribution" : "暂停分发",
        exact: true,
      })
      .waitFor();
    dialog = await open(en ? "Pause distribution" : "暂停分发");
    await confirm(dialog);
    await page
      .getByText(en ? "Distribution paused" : "分发已暂停", { exact: true })
      .waitFor();
    dialog = await open(en ? "Archive source" : "归档来源");
    await confirm(dialog);
    await page
      .getByRole("button", {
        name: en ? "Restore source" : "恢复来源",
        exact: true,
      })
      .waitFor();
    dialog = await open(en ? "Restore source" : "恢复来源");
    await confirm(dialog);
    await page
      .getByRole("button", {
        name: en ? "Archive source" : "归档来源",
        exact: true,
      })
      .waitFor();
    assert.equal(
      (await (await f.request("/sources/" + source.id, "alice")).json())
        .distribution_paused,
      true,
    );
    await page.reload();
    await page
      .getByText(en ? "Distribution paused" : "分发已暂停", { exact: true })
      .waitFor();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-lifecycle-paused-${lang}.png`,
        ),
        fullPage: true,
      });
    dialog = await open(en ? "Delete source" : "删除来源");
    await confirm(dialog);
    await page.waitForURL(/#\/sources$/);
    assert.equal(
      (await f.request("/sources/" + source.id, "alice")).status,
      404,
    );
    assert.equal(
      (await f.request("/subscriptions/" + bobId, "bob")).status,
      200,
    );
    assert.deepEqual(errors, []);
    await assertAuditSurface(page);await context.close();
  }
});
