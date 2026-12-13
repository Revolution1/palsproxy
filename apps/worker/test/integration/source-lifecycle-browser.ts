import {
  activateWithKeyboard,
  assertAuditSurface,
} from "../fixtures/spa-browser.ts";
import test from "node:test";
import { Response } from "miniflare";
import { mkdir } from "node:fs/promises";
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
      if (
        ["Archive source", "归档来源", "Delete source", "删除来源"].includes(
          name,
        )
      ) {
        await activateWithKeyboard(
          page.getByRole("button", {
            name: en ? "More actions" : "更多操作",
            exact: true,
          }),
        );
        await activateWithKeyboard(
          page.getByRole("menuitem", { name, exact: true }),
        );
      } else
        await activateWithKeyboard(
          page.getByRole("button", { name, exact: true }),
        );
      const dialog = page.getByRole("alertdialog");
      if (name === "Delete source" || name === "删除来源") {
        await dialog.getByText("alice", { exact: true }).waitFor();
        assert.equal(
          await dialog
            .getByText("My visible subscription", { exact: true })
            .count(),
          0,
        );
      } else
        await dialog
          .getByText("My visible subscription", { exact: true })
          .waitFor();
      assert.ok(
        !(await dialog.innerText()).includes("Private Bob subscription"),
      );
      // Review the completed impact snapshot before changing dependencies externally.
      await dialog
        .getByRole("button", {
          name: name,
          exact: true,
        })
        .and(page.locator(":not(:disabled)"))
        .waitFor();
      return dialog;
    };
    const confirm = async (dialog: any) => {
      await activateWithKeyboard(
        dialog.getByRole("button", {
          name: await dialog.getByRole("heading").innerText(),
          exact: true,
        }),
      );
    };
    let dialog = await open(en ? "Pause distribution" : "暂停分发");
    await activateWithKeyboard(
      dialog.getByRole("button", { name: en ? "Cancel" : "取消", exact: true }),
    );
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
    await activateWithKeyboard(
      dialog.getByRole("button", {
        name: en ? "Review current impact" : "重新核对影响",
        exact: true,
      }),
    );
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
      en ? "Resume distribution" : "恢复分发",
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
        name: en ? "Restore source" : "恢复来源",
        exact: true,
      })
      .waitFor({ state: "hidden" });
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
    await assertAuditSurface(page);
    await context.close();
  }
});

for (const lang of ["zh-CN", "en"])
  test("source owner complete maintenance " + lang, async (t) => {
    const en = lang === "en",
      origin = "http://127.0.0.1:18855";
    const out = process.env.PALSPROXY_SCREENSHOT_DIR;
    const expiresAt = Math.floor(Date.now() / 1000) + 30 * 86_400;
    const f = await circleFixture(t, {
      runtime: true,
      origin,
      outboundService: async () =>
        new Response(
          "ss://" +
            btoa("aes-128-gcm:synthetic-maintenance") +
            "@example.invalid:443#Tokyo",
          {
            headers: {
              "subscription-userinfo":
                `upload=1073741824; download=2147483648; total=10737418240; expire=${expiresAt}`,
            },
          },
        ),
    });
    const source = await f.request("/sources", "alice", "POST", {
      name: "东京日常线路",
      kind: "subscription_url",
      url: "https://example.invalid/airport",
    });
    assert.equal(source.status, 201);
    const s = await source.json();
    const read = async () =>
      await (await f.request("/sources/" + s.id, "alice")).json();
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const c = await spaContext(browser, f, origin, lang, "alice");
    const p = await c.newPage();
    await p.setViewportSize({ width: 1440, height: 1000 });
    p.setDefaultTimeout(10000);
    if (out) await mkdir(out, { recursive: true });
    const shot = async (name: string) => {
      await p.evaluate(() => {
        (document.activeElement as HTMLElement)?.blur();
        window.scrollTo({ top: 0, behavior: "instant" });
      });
      await p.waitForFunction(() => scrollY === 0);
      if (out)
        await p.screenshot({
          path: out + "/" + name + "-" + (en ? "en" : "zh") + ".png",
          animations: "disabled",
        });
      assert.equal(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
    };
    await p.goto(origin + "/#/sources/" + s.id);
    await p
      .getByRole("heading", { name: "东京日常线路", exact: true })
      .waitFor();
    await p
      .getByText(en ? "Sync succeeded" : "同步成功", { exact: true })
      .waitFor();
    await shot("after-overview");
    const pause = p.getByRole("button", {
      name: en ? "Pause distribution" : "暂停分发",
      exact: true,
    });
    const bounds = await pause.boundingBox();
    assert(bounds && bounds.y + bounds.height < 1000);
    console.log(lang, "pause action first viewport", bounds?.y);
    await p
      .getByRole("tab", {
        name: en ? "Sharing and limits" : "分享与限制",
        exact: true,
      })
      .click();
    await p
      .getByRole("combobox", { name: en ? "Sharing" : "分享范围", exact: true })
      .click();
    await p
      .getByRole("option", {
        name: en ? "Entire circle" : "整个朋友圈",
        exact: true,
      })
      .click();
    const sharing = p.waitForResponse(
      (r: any) =>
        r.request().method() === "PUT" &&
        new URL(r.url()).pathname === "/api/v1/sources/" + s.id + "/sharing",
    );
    await p
      .getByRole("button", {
        name: en ? "Save sharing settings" : "保存分享设置",
        exact: true,
      })
      .click();
    assert.equal((await sharing).status(), 200);
    assert.equal((await f.request("/sources/" + s.id, "bob")).status, 200);
    await shot("after-sharing");
    const br = await f.request("/subscriptions", "bob", "POST", {
      name: "Private friend subscription",
      inputs: [{ source_id: s.id, required: true, selector: { mode: "all" } }],
    });
    assert.equal(br.status, 201);
    const sub = await br.json();
    const link = await (
      await f.request("/subscriptions/" + sub.id + "/link", "bob")
    ).json();
    const download = async () =>
      await f.dispatch(link.url, { method: "GET", headers: {} });
    assert.equal((await download()).status, 200);
    await p
      .getByRole("tab", { name: en ? "Overview" : "概览", exact: true })
      .click();
    const act = async (name: string, more = false, retry = false) => {
      if (more) {
        await p
          .getByRole("button", {
            name: en ? "More actions" : "更多操作",
            exact: true,
          })
          .click();
        await p.getByRole("menuitem", { name, exact: true }).click();
      } else await p.getByRole("button", { name, exact: true }).click();
      const d = p.getByRole("alertdialog"),
        confirm = d.getByRole("button", {
          name: name,
          exact: true,
        });
      await p.waitForFunction(
        (el: HTMLButtonElement) => !el.disabled,
        await confirm.elementHandle(),
      );
      if (retry) {
        const path = origin + "/api/v1/sources/" + s.id + "/lifecycle";
        await p.route(path, (r: any) =>
          r.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              error: { code: "storage_unavailable", retryable: true },
            }),
          }),
        );
        await confirm.click();
        await d.getByRole("alert").waitFor();
        assert.equal((await read()).distribution_paused, false);
        await shot("after-pause-error");
        await p.unroute(path);
        await d
          .getByRole("button", {
            name: en ? "Review current impact" : "重新核对影响",
            exact: true,
          })
          .click();
        await p.waitForFunction(
          (el: HTMLButtonElement) => !el.disabled,
          await confirm.elementHandle(),
        );
      }
      const result = p.waitForResponse(
        (r: any) =>
          r.request().method() === "PUT" &&
          new URL(r.url()).pathname ===
            "/api/v1/sources/" + s.id + "/lifecycle",
      );
      await confirm.click();
      assert.equal((await result).status(), 200);
      await d.waitFor({ state: "hidden" });
    };
    await act(en ? "Pause refresh" : "暂停刷新");
    assert.equal((await read()).refresh_paused, true);
    assert.equal((await download()).status, 200);
    await act(en ? "Resume refresh" : "恢复刷新");
    assert.equal((await read()).refresh_paused, false);
    await act(en ? "Pause distribution" : "暂停分发", false, true);
    assert.equal((await read()).distribution_paused, true);
    assert.equal((await download()).status, 409);
    await p
      .getByText(
        en
          ? "Providing nodes is paused. You and your friends can no longer use this source in newly downloaded configurations."
          : "已暂停提供，自己和朋友后续下载的订阅不能再使用此来源。",
        { exact: true },
      )
      .waitFor();
    await shot("after-paused");
    await act(en ? "Resume distribution" : "恢复分发");
    assert.equal((await read()).distribution_paused, false);
    assert.equal((await download()).status, 200);
    await act(en ? "Pause refresh" : "暂停刷新");
    await act(en ? "Archive source" : "归档来源", true);
    assert.equal((await read()).status, "archived");
    assert.equal((await download()).status, 409);
    await p
      .getByRole("button", {
        name: en ? "Restore source" : "恢复来源",
        exact: true,
      })
      .waitFor();
    await shot("after-archived");
    await act(en ? "Restore source" : "恢复来源");
    const restored = await read();
    assert.equal(restored.status, "active");
    assert.equal(restored.refresh_paused, true);
    assert.equal(restored.distribution_paused, false);
    assert.equal((await download()).status, 200);
    await p
      .getByText(
        en
          ? "Refreshing is paused. Existing nodes remain available under the current sharing settings."
          : "已暂停更新，现有节点仍按分享范围用于订阅。",
        { exact: true },
      )
      .waitFor();
    await shot("after-restored");
    console.log(
      lang,
      "sharing, failure retry, pause, restore and original friend link verified",
    );
    await c.close();
  });
