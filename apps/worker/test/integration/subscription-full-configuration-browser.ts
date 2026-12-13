import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

const surge = process.env.PALSPROXY_CLIENT_TARGET === "surge";
const singBox = process.env.PALSPROXY_CLIENT_TARGET === "sing-box";

test("full configuration requires explicit confirmation and rechecks each download without retaining secrets on close", async (t) => {
  const origin = "http://127.0.0.1:18870";
  const f = await circleFixture(t, { runtime: true, origin });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Full source",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "synthetic.invalid",
          port: 443,
          password: "browser-full-canary",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", {
      name: "Private configuration",
      target: surge ? "surge" : singBox ? "sing-box" : "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    })
  ).json();
  const count = async () =>
    Number(
      (await f.db
        .prepare(
          "SELECT distribution_count FROM source_usage_summaries WHERE source_id=? AND member_id=?",
        )
        .bind(source.id, f.ids.alice)
        .first("distribution_count")) ?? 0,
    );
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      start = await count();
    const context = await spaContext(browser, f, origin, lang);
    const page = await context.newPage();
    await page.goto(origin + `/#/subscriptions/${sub.id}?tab=history`);
    await page
      .getByRole("button", {
        name: en ? "View generated configuration" : "查看生成配置",
        exact: true,
      })
      .click();
    const sheet = page.getByRole("dialog");
    await sheet.locator("pre code").waitFor();

    const ruleCount = singBox ? 76 : 77;
    await sheet.getByText(en ? `Destination-specific rules: ${ruleCount}` : `${ruleCount} 条目的地分流规则`, {exact:true}).waitFor();
    if (process.env.PALSPROXY_SCREENSHOT_DIR) {
      await page.screenshot({
        path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `routing-preview-${sub.target}-${lang}.png`),
        animations: "disabled",
      });
    }
    const reveal = sheet.getByRole("button", {
      name: en ? "View full configuration" : "查看完整配置",
      exact: true,
    });
    await reveal.click();
    const confirmation = page.getByRole("alertdialog");
    await confirmation.waitFor();
    assert.equal(await count(), start);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `full-configuration-confirm-${surge ? "surge-" : singBox ? "sing-box-" : ""}${lang}.png`,
        ),
        animations: "disabled",
      });
    await confirmation
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true })
      .click();
    assert.equal(await count(), start);
    await confirmation.waitFor({ state: "hidden" });
    await reveal.click();
    const full = page.waitForResponse((r: any) =>
      r.url().endsWith(`/subscriptions/${sub.id}/configuration`),
    );
    await confirmation
      .getByRole("button", {
        name: en ? "View full configuration" : "查看完整配置",
        exact: true,
      })
      .click();
    assert.equal((await full).status(), 200);
    await page.waitForFunction(() =>
      document
        .querySelector("pre code")
        ?.textContent?.includes("browser-full-canary"),
    );
    assert.equal(await count(), start + 1);
    await sheet
      .getByRole("button", {
        name: en ? "Hide full configuration" : "隐藏完整配置",
        exact: true,
      })
      .click();
    await page.waitForFunction(
      () =>
        !document
          .querySelector("pre code")
          ?.textContent?.includes("browser-full-canary"),
    );
    await sheet
      .getByRole("button", {
        name: en ? "Download full configuration" : "下载完整配置",
        exact: true,
      })
      .click();
    const downloaded = page.waitForEvent("download");
    await confirmation
      .getByRole("button", {
        name: en ? "Download full configuration" : "下载完整配置",
        exact: true,
      })
      .click();
    const file = await downloaded;
    assert.equal(file.suggestedFilename(), `Private configuration.${surge ? "conf" : singBox ? "json" : "yaml"}`);
    assert((await readFile((await file.path())!, "utf8")).includes("browser-full-canary"));
    await file.delete();
    assert.equal(await count(), start + 2);
    await confirmation.waitFor({ state: "hidden" });
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "hidden" });
    const openPreview = page.getByRole("button", {
      name: en ? "View generated configuration" : "查看生成配置",
      exact: true,
    });
    const previewPath = "**/configuration-preview";
    await page.route(previewPath, () => {});
    const stalled = page.waitForRequest(previewPath);
    await openPreview.click();
    await stalled;
    const aborted = page.waitForEvent("requestfailed", {
      predicate: (request: { url(): string }) => request.url().endsWith("/configuration-preview"),
    });
    await page.keyboard.press("Escape");
    assert.match((await aborted).failure()?.errorText ?? "", /ERR_ABORTED/);
    await sheet.waitFor({ state: "hidden" });
    await page.unroute(previewPath);
    await openPreview.click();
    await sheet.locator("pre code").waitFor();

    assert(!(await page.locator("pre code").textContent())?.includes("browser-full-canary"));
    await page.route("**/configuration", (route: any) =>
      route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "forbidden",
            message: "Denied",
            retryable: false,
            next_action: "check",
          },
          request_id: crypto.randomUUID(),
        }),
      }),
    );
    await reveal.click();
    const denied = page.waitForResponse((r: any) =>
      r.url().endsWith(`/subscriptions/${sub.id}/configuration`),
    );
    await confirmation
      .getByRole("button", {
        name: en ? "View full configuration" : "查看完整配置",
        exact: true,
      })
      .click();
    assert.equal((await denied).status(), 403);
    await confirmation.waitFor();
    assert(!(await page.locator("pre code").textContent())?.includes("browser-full-canary"));
    await page.close();
    await context.unrouteAll({behavior:"wait"});
    await context.close();
  }
});
