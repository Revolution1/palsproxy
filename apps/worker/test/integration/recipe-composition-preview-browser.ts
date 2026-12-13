import test from "node:test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import {
  activateWithKeyboard,
  launchBrowser,
  spaContext,
  assertAuditSurface,
} from "../fixtures/spa-browser.ts";

test("draft template preview binds a fixed script and independent parameters without applying", async (t) => {
  const origin = "http://127.0.0.1:18929";
  const f = await circleFixture(t, {
    runtime: true,
    scriptExecution: true,
    origin,
  });
  const create = async (path: string, body: unknown) => {
    const response = await f.request(path, "alice", "POST", body);
    assert.equal(response.status, 201);
    return response.json();
  };
  const source = await create("/sources", {
    name: "Preview source",
    kind: "manual",
    nodes: [
      {
        name: "Tokyo",
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "test-only",
      },
    ],
  });
  const script = await create("/recipes", {
    name: "Preview script",
    bundle: {
      sdk_version: "1",
      target: "clash-meta",
      payload: {
        kind: "script",
        language: "javascript",
        parameterDefinitions: {
          label: {
            type: "string",
            label: "Group name",
            default: "Default group",
          },
        },
        source:
          "export default ctx=>({sdk_version:'1',target:'clash-meta',nodes:ctx.nodes.map(n=>({ref:n.ref})),groups:[{id:'main',name:ctx.params.label,type:'select',members:ctx.nodes.map(n=>({kind:'node',ref:n.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'main'}}]})",
      },
    },
  });
  const template = await create("/recipes", {
    name: "Draft template",
    bundle: {
      sdk_version: "1",
      target: "clash-meta",
      payload: {
        kind: "template",
        format: "json",
        parameterDefinitions: {
          port: { type: "number", label: "Port", default: 7890 },
        },
        source: JSON.stringify({
          schema_version: 2,
          base: {},
          parameter_bindings: { "mixed-port": "port" },
          bindings: {
            nodes: "script.nodes",
            groups: "script.groups",
            rules: "script.rules",
          },
        }),
      },
    },
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    if (en) await page.setViewportSize({ width: 375, height: 844 });
    const writes: string[] = [];
    page.on("request", (request: any) => {
      if (!["GET", "HEAD"].includes(request.method()))
        writes.push(new URL(request.url()).pathname);
    });
    const versionPath = "/api/v1/recipes/" + template.id + "/versions/1";
    let readStatus = 200;
    await page.route("**" + versionPath, async (route: any) => {
      if (readStatus === 200) return route.fallback();
      return route.fulfill({
        status: readStatus,
        contentType: "application/json",
        body: JSON.stringify({
          request_id: crypto.randomUUID(),
          error: {
            code: readStatus === 403 ? "forbidden" : "internal_error",
            message: "Unavailable",
            retryable: readStatus !== 403,
            next_action: readStatus === 403 ? "request_access" : "retry",
          },
        }),
      });
    });
    const reloadVersion = async (status: number) => {
      await context.setOffline(true);
      await page.waitForFunction(() => !navigator.onLine);
      readStatus = status;
      const response = page.waitForResponse(
        (r: any) =>
          new URL(r.url()).pathname === versionPath && r.status() === status,
      );
      await context.setOffline(false);
      await response;
    };
    await page.goto(origin + `/#/recipes/${template.id}/versions/1?tab=test`);
    await page
      .getByRole("checkbox", { name: "Preview source", exact: true })
      .check();
    await page
      .getByLabel(en ? "Source 1 alias" : "来源 1 别名", { exact: true })
      .fill("daily");
    const run = page.getByRole("button", {
      name: en ? "Run recipe test" : "运行编排测试",
      exact: true,
    });
    assert.equal(await run.isDisabled(), true);
    await activateWithKeyboard(
      page.getByRole("button", {
        name: en ? "Choose script" : "选择脚本",
        exact: true,
      }),
    );
    await page.getByRole("button", { name: /Preview script ·/ }).click();
    await page.getByLabel("Group name", { exact: true }).fill("Test group");
    await page.getByLabel("Port", { exact: true }).fill("7899");
    await page.getByRole("combobox", { name: en ? "Output format" : "输出格式", exact: true }).click();
    await page.getByRole("option", { name: "sing-box", exact: true }).click();
    if (!en) {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      const actionBox = await run.boundingBox();
      assert(actionBox && actionBox.y > 0 && actionBox.y + actionBox.height <= page.viewportSize()!.height);
    }
    const response = page.waitForResponse(
      (r: any) =>
        r.url().endsWith(`/recipes/${template.id}/versions/1/preview`) &&
        r.request().method() === "POST",
    );
    await activateWithKeyboard(run);
    const preview = await response;
    assert.equal(preview.status(), 200);
    const body = preview.request().postDataJSON();
    assert.equal(body.target, "sing-box");
    assert.deepEqual(body.script, { recipe_id: script.id, version: 1 });
    assert.deepEqual(body.script_params, { label: "Test group" });
    assert.deepEqual(body.params, { port: 7899 });
    assert.equal(body.inputs[0].source_id, source.id);
    assert.equal(body.inputs[0].source_alias, "daily");
    assert.equal((await preview.json()).nodes[0].source_alias, "daily");
    const result = await preview.json();
    assert.equal(result.groups[0].name, "Test group");
    assert.equal(result.settings["mixed-port"], 7899);
    await page
      .getByRole("heading", { name: "Test group · select", exact: true })
      .waitFor();
    const summary = page.getByRole("heading", { name: en ? /^Preview:/ : /^预览：/ });
    await summary.waitFor();
    const summaryBox = await summary.boundingBox();
    assert(summaryBox && summaryBox.y >= 0 && summaryBox.y + summaryBox.height <= page.viewportSize()!.height);
    if (process.env.PALSPROXY_SCREENSHOT_DIR) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await mkdir(process.env.PALSPROXY_SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `asset-composition-preview-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    }
    await reloadVersion(503);
    await page.getByRole("alert").first().waitFor();
    assert.equal(
      await page.getByLabel("Group name", { exact: true }).inputValue(),
      "Test group",
    );
    assert.equal(
      await page.getByLabel("Port", { exact: true }).inputValue(),
      "7899",
    );
    assert.equal(
      await page
        .getByRole("checkbox", { name: "Preview source", exact: true })
        .isChecked(),
      true,
    );
    assert.equal(
      await page
        .getByLabel(en ? "Source 1 alias" : "来源 1 别名", { exact: true })
        .inputValue(),
      "daily",
    );
    assert.equal(await run.isDisabled(), true);
    assert.equal(
      await page
        .getByRole("heading", { name: "Test group · select", exact: true })
        .count(),
      0,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          "asset-preview-read-error-" + lang + ".png",
        ),
        fullPage: true,
      });
    }
    readStatus = 200;
    await page
      .getByRole("button", {
        name: en ? "Check again" : "重新检查",
        exact: true,
      })
      .first()
      .click();
    await page.getByRole("alert").waitFor({ state: "hidden" });
    assert.equal(
      await page.getByLabel("Group name", { exact: true }).inputValue(),
      "Test group",
    );
    assert.equal(
      await page.getByLabel("Port", { exact: true }).inputValue(),
      "7899",
    );
    assert.equal(await run.isDisabled(), false);
    assert.equal(
      await page
        .getByRole("heading", { name: "Test group · select", exact: true })
        .count(),
      0,
    );
    await page.getByLabel("Group name", { exact: true }).fill("Changed group");
    assert.equal(
      await page
        .getByRole("heading", { name: "Test group · select", exact: true })
        .count(),
      0,
    );
    await page
      .getByRole("button", {
        name: en ? "No processing script" : "未使用处理脚本",
        exact: true,
      })
      .click();
    assert.equal(await run.isDisabled(), true);
    assert.deepEqual(writes, [
      `/api/v1/recipes/${template.id}/versions/1/preview`,
    ]);
    assert.equal(
      (await (await f.request("/subscriptions", "alice")).json()).items.length,
      0,
    );
    await reloadVersion(403);
    await page.getByRole("alert").first().waitFor();
    assert.equal(await page.getByLabel("Port", { exact: true }).count(), 0);
    readStatus = 200;
    await page
      .getByRole("button", {
        name: en ? "Check again" : "重新检查",
        exact: true,
      })
      .first()
      .click();
    await page.getByLabel("Port", { exact: true }).waitFor();
    assert.equal(
      await page
        .getByRole("checkbox", { name: "Preview source", exact: true })
        .isChecked(),
      false,
    );
    assert.equal(
      await page.getByLabel("Port", { exact: true }).inputValue(),
      "7890",
    );
    assert.equal(await run.isDisabled(), true);
    await assertAuditSurface(page);
    await context.close();
  }
});
