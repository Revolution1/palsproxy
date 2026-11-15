import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

const surge = process.env.PALSPROXY_CLIENT_TARGET === "surge";
const singBox = process.env.PALSPROXY_CLIENT_TARGET === "sing-box";

test("generated configuration drawer loads redacted YAML, clears failures and reopens fresh in both languages", async (t) => {
  const origin = "http://127.0.0.1:18869";
  const f = await circleFixture(t, { runtime: true, origin });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Config source",
      kind: "manual",
      nodes: [
        {
          name: "Safe node",
          protocol: "ss",
          server: "hidden-server.invalid",
          port: 31234,
          password: "hidden-password-canary",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  const created = await f.request("/subscriptions", "alice", "POST", {
    name: "Daily connection",
    target: surge ? "surge" : singBox ? "sing-box" : "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  });
  assert.equal(created.status, 201);
  const sub = await created.json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang);
    const page = await context.newPage();
    await page.goto(origin + `/#/subscriptions/${sub.id}`);
    const opener = page.getByRole("button", {
      name: en ? "View generated configuration" : "查看生成配置",
      exact: true,
    });
    await opener.click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("pre code").waitFor();
    if (singBox) assert.ok(JSON.parse(await dialog.locator("pre code").innerText()).outbounds);
    if (surge) assert.match(await dialog.locator("pre code").innerText(), /\[Proxy\]/);
    const text = await dialog.innerText();
    assert(text.includes("REDACTED"));
    assert(!text.includes("hidden-password-canary"));
    assert(!text.includes("hidden-server.invalid"));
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
          `subscription-configuration-${surge ? "surge-" : singBox ? "sing-box-" : ""}${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    await page.route("**/configuration-preview", (route: any) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "storage_unavailable",
            message: "Unavailable",
            retryable: true,
            next_action: "retry",
          },
          request_id: crypto.randomUUID(),
        }),
      }),
    );
    const failure = page.waitForResponse((r: any) =>
      r.url().endsWith("/configuration-preview"),
    );
    await dialog
      .getByRole("button", {
        name: en ? "Generate redacted preview" : "生成脱敏预览",
        exact: true,
      })
      .click();
    assert.equal((await failure).status(), 503);
    await dialog.locator("pre").waitFor({ state: "detached" });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.waitForFunction(
      (element: Element) => document.activeElement === element,
      await opener.elementHandle(),
    );
    assert.equal(
      await opener.evaluate(
        (element: any) => document.activeElement === element,
      ),
      true,
    );
    await page.unroute("**/configuration-preview");
    const fresh = page.waitForResponse((r: any) =>
      r.url().endsWith("/configuration-preview"),
    );
    await opener.click();
    assert.equal((await fresh).status(), 200);
    await dialog.locator("pre code").waitFor();
    assert.deepEqual(
      await (await f.request(`/subscriptions/${sub.id}`, "alice")).json(),
      sub,
    );
    assert.equal(
      await f.db
        .prepare("SELECT count(*) AS n FROM source_ip_issues")
        .first("n"),
      0,
    );
    await page.keyboard.press("Escape");
    await page.goto(origin + `/#/subscriptions/${sub.id}?tab=advanced`);
    await page
      .getByRole("button", {
        name: en ? "View generated configuration" : "查看生成配置",
        exact: true,
      })
      .click();
    await page.getByRole("dialog").locator("pre code").waitFor();
    assert.deepEqual(
      await (await f.request(`/subscriptions/${sub.id}`, "alice")).json(),
      sub,
    );
    await page.close();
    await context.unrouteAll({behavior:"wait"});
    await context.close();
  }
});
