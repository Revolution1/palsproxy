import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import {
  launchBrowser,
  spaContext,
  activateWithKeyboard,
  assertAuditSurface,
} from "../fixtures/spa-browser.ts";

test("required source aliases are explained, validated and bound in both languages", async (t) => {
  const origin = "http://127.0.0.1:18931",
    f = await circleFixture(t, { runtime: true, origin });
  for (const name of ["Daily source", "Other source"]) {
    const r = await f.request("/sources", "alice", "POST", {
      name,
      kind: "manual",
      nodes: [
        {
          name: "Tokyo",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic",
        },
      ],
    });
    assert.equal(r.status, 201);
  }
  const created = await f.request("/recipes", "alice", "POST", {
    name: "Alias template",
    bundle: {
      sdk_version: "1",
      target: "clash-meta",
      payload: {
        kind: "template",
        format: "yaml",
        source: `# Route only the daily source
schema_version: 1
groups:
  - id: main
    name: Only daily
    type: select
    members:
      - kind: nodes
        source_alias: daily
rules:
  - type: MATCH
    policy: {kind: group, id: main}
`,
      },
    },
  });
  assert.equal(created.status, 201);
  const asset = await created.json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    if (en) await page.setViewportSize({ width: 375, height: 844 });
    await page.goto(origin + `/#/recipes/${asset.id}/versions/1`);
    const required = en
      ? "Required source aliases: daily"
      : "需要绑定的来源别名：daily";
    await page.getByText(required, { exact: true }).waitFor();
    await activateWithKeyboard(page.getByRole("tab", { name: en ? "Read-only code" : "只读代码", exact: true }));
    await page.locator("pre code").filter({ hasText: "# Route only the daily source" }).waitFor();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({ path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `template-comment-${lang}.png`), animations: "disabled" });
    await activateWithKeyboard(
      page.getByRole("tab", { name: en ? "Test" : "试运行", exact: true }),
    );
    await page
      .getByRole("checkbox", { name: "Daily source", exact: true })
      .check();
    const run = page.getByRole("button", {
      name: en ? "Preview routing" : "预览分流结果",
      exact: true,
    });
    assert.equal(await run.isDisabled(), true);
    const alias = page.getByLabel(en ? "Source 1 alias" : "来源 1 别名", {
      exact: true,
    });
    await alias.fill("daily");
    assert.equal(await run.isEnabled(), true);
    await page
      .getByRole("checkbox", { name: "Other source", exact: true })
      .check();
    const other = page.getByLabel(en ? "Source 2 alias" : "来源 2 别名", {
      exact: true,
    });
    await other.fill("daily");
    assert.equal(await run.isDisabled(), true);
    assert.equal(await alias.getAttribute("aria-invalid"), "true");
    await other.fill("other");
    assert.equal(await run.isEnabled(), true);
    const response = page.waitForResponse(
      (r: any) =>
        r.url().endsWith("/preview") && r.request().method() === "POST",
    );
    await activateWithKeyboard(run);
    const preview = await response;
    assert.equal(preview.status(), 200);
    assert.equal((await preview.json()).nodes.length, 1);
    await page
      .getByRole("heading", { name: "Only daily · select", exact: true })
      .waitFor();
    if (process.env.PALSPROXY_SCREENSHOT_DIR) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-alias-preview-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    }
    await alias.fill("missing");
    assert.equal(await run.isDisabled(), true);
    assert.equal(
      await page
        .getByRole("heading", { name: "Only daily · select", exact: true })
        .count(),
      0,
    );
    assert.equal(
      (await (await f.request("/subscriptions", "alice")).json()).items.length,
      0,
    );
    await assertAuditSurface(page);
    await context.close();
  }
});
