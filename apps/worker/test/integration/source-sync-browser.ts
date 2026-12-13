import {activateWithKeyboard,assertAuditSurface} from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import { type Request, Response } from "miniflare";
import { circleFixture } from "../fixtures/circle.ts";

// Real Worker, auth, D1 and built SPA; only the external upstream is a synthetic fixture.
test("saved URL source shows background progress, retains failures, and retries in desktop Chinese and mobile English", async (t) => {
  const origin = "http://127.0.0.1:18791";
  let release!: () => void,
    gate = Promise.resolve(),
    fail = true,
    calls = 0;
  t.after(() => release?.());
  const uri =
    "ss://" +
    btoa("aes-128-gcm:synthetic-browser-password") +
    "@edge.example.invalid:443#Synthetic%20node";
  const f = await circleFixture(t, {
    runtime: true,
    origin,
    
    
    outboundService: async (request: Request) => {
      assert.equal(
        new URL(request.url).origin,
        "https://upstream.example.invalid",
      );
      calls++;
      await gate;
      return new Response(
        fail ? "private upstream response" : uri,
        { status: fail ? 403 : 200 },
      );
    },
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang);
    const page = await context.newPage(),
      errors: string[] = [];
    page.setDefaultTimeout(10000);
    page.on("pageerror", (e: Error) => errors.push(e.message));
    fail = true;
    gate = new Promise((r) => {
      release = r;
    });
    await page.goto(origin + "/#/sources/new");
    await page
      .getByLabel(en ? "Source name" : "来源名称", { exact: true })
      .fill("Source sync " + lang);
    await page
      .locator("#upstream-url")
      .fill("https://upstream.example.invalid/sub?token=synthetic-" + lang);
    await activateWithKeyboard(page
      .getByRole("button", {
        name: en ? "Save source" : "保存来源",
        exact: true,
      }));
    await page.waitForURL(/#\/sources\/[a-f0-9-]+$/);
    await page
      .getByText(en ? "No valid node snapshot yet." : "尚无有效节点快照。", {
        exact: true,
      })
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
    const id = page.url().split("/sources/")[1];
    assert.equal(
      (await f.db
        .prepare("SELECT COUNT(*) AS n FROM sources WHERE id=?")
        .bind(id)
        .first())!.n,
      1,
    );
    await page.reload();
    await page
      .getByText(en ? "No valid node snapshot yet." : "尚无有效节点快照。", {
        exact: true,
      })
      .waitFor();
    release();
    await page
      .getByRole("button", {
        name: en ? "Retry sync" : "重试同步",
        exact: true,
      })
      .waitFor();
    assert.equal(
      await page
        .getByRole("button", {
          name: en ? "Retry sync" : "重试同步",
          exact: true,
        })
        .isEnabled(),
      true,
    );
    await page.getByText(/HTTP 403/).waitFor();
    const failureText = await page.getByRole("main").innerText();
    assert.ok(failureText.includes(en ? "server-side sync" : "可供服务器同步的订阅地址"));
    assert.ok(!failureText.includes("token=synthetic"));
    assert.ok(!failureText.includes("private upstream response"));
    const [retry] = await Promise.all([
      page.waitForResponse((response: { url(): string }) => response.url().endsWith("/sources/" + id + "/refresh")),
      activateWithKeyboard(page.getByRole("button", { name: en ? "Retry sync" : "重试同步", exact: true })),
    ]);
    assert.equal(retry.status(), 503);
    assert.equal((await retry.json()).error.upstream_status, 403);
    await page.getByRole("alert").getByText(en ? "Request reference" : "请求编号", { exact: false }).waitFor();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-sync-failed-${lang}.png`,
        ),
        fullPage: true,
      });
    fail = false;
    await activateWithKeyboard(page
      .getByRole("button", {
        name: en ? "Retry sync" : "重试同步",
        exact: true,
      }));
    await page
      .getByText(en ? "Sync succeeded" : "同步成功", { exact: true })
      .waitFor();
    assert.equal(
      await page
        .getByRole("button", {
          name: en ? "Use in subscription" : "用于订阅",
          exact: true,
        })
        .isEnabled(),
      true,
    );
    await activateWithKeyboard(page
      .getByRole("tab", { name: en ? "Nodes" : "节点", exact: true }));
    await page.getByText("Synthetic node", { exact: true }).waitFor();
    const status = await (await f.request("/sources/" + id, "alice")).json();
    assert.equal(status.revision, 2);
    assert.equal(status.remote.sync.state, "succeeded");
    assert.equal(
      (await f.db
        .prepare("SELECT COUNT(*) AS n FROM source_sync_jobs WHERE source_id=?")
        .bind(id)
        .first())!.n,
      3,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    assert.equal(
      await page.locator("select:not([aria-hidden=true])").count(),
      0,
    );
    assert.deepEqual(errors, []);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-sync-ready-${lang}.png`,
        ),
        fullPage: true,
      });
    await assertAuditSurface(page);await context.close();
  }
  assert.equal(calls, 6);
});
