import { activateWithKeyboard, assertAuditSurface, launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

import { createServer } from "node:http";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
type DirectoryRoute = {
  fulfill(input: {
    status: number;
    contentType: string;
    body: string;
  }): Promise<void>;
};
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";


for (const lang of ["zh-CN", "en"]) {
  test(`automation guidance and task presets ${lang}`, async (t) => {
    const origin = "http://127.0.0.1:18827";
    const f = await circleFixture(t, { runtime: true, origin });
    const machine = await (
      await f.request("/machines", "alice", "POST", {
        name: "Selected automation server",
      })
    ).json();
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const context = await spaContext(browser, f, origin, lang);
    const page = await context.newPage();
    const archive = await readFile(
      fileURLToPath(
        new URL(
          "../../../web/dist/downloads/palsproxy-skill.tar.gz",
          import.meta.url,
        ),
      ),
    );
    const downloadServer = createServer((request, response) => {
      if (request.url !== "/downloads/palsproxy-skill.tar.gz") {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, {
        "Content-Type": "application/gzip",
        "Content-Disposition": 'attachment; filename="palsproxy-skill.tar.gz"',
        "Content-Length": archive.length,
      });
      response.end(archive);
    });
    downloadServer.listen(18827, "127.0.0.1");
    await once(downloadServer, "listening");
    t.after(
      () =>
        new Promise<void>((done, reject) =>
          downloadServer.close((error) => (error ? reject(error) : done())),
        ),
    );
    await page.route(
      origin + "/downloads/**",
      (route: { continue(): Promise<void> }) => route.continue(),
    );

    const errors: string[] = [];
    page.on("pageerror", (error: Error) => errors.push(error.message));
    await page.goto(origin + "/#/automation");
    await page.getByRole("link", { name: "OpenAPI", exact: true }).waitFor();
    assert.equal(
      await page.locator('a[href="/api/v1/capabilities"]').count(),
      1,
    );
    const downloadEvent = page.waitForEvent("download");
    await activateWithKeyboard(
      page.getByRole("link", {
        name: lang === "en" ? "Download skill" : "下载 skill",
        exact: true,
      }),
    );
    const download = await downloadEvent;
    assert.equal(download.suggestedFilename(), "palsproxy-skill.tar.gz");
    assert.deepEqual(
      await readFile(await download.path()),
      await readFile(
        fileURLToPath(
          new URL(
            "../../../web/dist/downloads/palsproxy-skill.tar.gz",
            import.meta.url,
          ),
        ),
      ),
    );

    for (const name of lang === "en"
      ? ["Add a source", "Create subscription", "Test assets", "Manage nodes"]
      : ["添加来源", "创建订阅", "测试资产", "管理节点"]) {
      await activateWithKeyboard(page.getByRole("tab", { name, exact: true }));
      assert.equal(
        await page.getByRole("tabpanel").locator("blockquote").count(),
        1,
      );
    }
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        `automation-${lang}.png`,
      ),
      fullPage: true,
    });
    await activateWithKeyboard(
      page.getByRole("button", {
        name: lang === "en" ? "Create key" : "创建密钥",
        exact: true,
      }),
    );
    await activateWithKeyboard(page.locator("#key-preset"));
    await activateWithKeyboard(
      page.getByRole("option", {
        name: lang === "en" ? "Read server status" : "查看服务器状态",
        exact: true,
      }),
    );
    assert.equal(
      await page
        .getByRole("dialog")
        .getByRole("checkbox", { checked: true })
        .count(),
      1,
    );
    // Task presets expose the resources needed for their complete task, without creation grants.
    for (const [label, count] of (lang === "en"
      ? [
          ["Upload and test assets", 3],
          ["Test and apply assets to subscriptions", 5],
          ["Maintain server nodes", 2],
        ]
      : [
          ["上传并测试资产", 3],
          ["测试资产并应用到订阅", 5],
          ["维护服务器节点", 2],
        ]) as [string, number][]) {
      await activateWithKeyboard(page.locator("#key-preset"));
      await activateWithKeyboard(
        page.getByRole("option", { name: label, exact: true }),
      );
      assert.equal(
        await page
          .getByRole("dialog")
          .getByRole("checkbox", { checked: true })
          .count(),
        count,
      );
    }
    await activateWithKeyboard(page.locator("#key-preset"));
    await activateWithKeyboard(
      page.getByRole("option", {
        name: lang === "en" ? "Read server status" : "查看服务器状态",
        exact: true,
      }),
    );
    await page
      .getByRole("checkbox", {
        name:
          lang === "en" ? "Read selected DNS connections" : "读取选定 DNS 授权",
        exact: true,
      })
      .check();
    assert.equal(
      await page.locator("#key-preset").innerText(),
      lang === "en" ? "Custom permissions" : "自定义权限",
    );
    await page
      .getByRole("dialog")
      .getByText(lang === "en" ? "DNS connections" : "DNS 连接", {
        exact: true,
      })
      .waitFor();
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        `automation-preset-${lang}.png`,
      ),
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page
      .getByRole("checkbox", {
        name: "Selected automation server",
        exact: true,
      })
      .check();
    await page.locator("#key-name").fill("Read server and DNS");
    await activateWithKeyboard(
      page
        .getByRole("dialog")
        .getByRole("button", {
          name: lang === "en" ? "Create key" : "创建密钥",
          exact: true,
        }),
    );
    await page
      .getByRole("textbox", {
        name: lang === "en" ? "Key secret" : "密钥原文",
        exact: true,
      })
      .waitFor();
    await activateWithKeyboard(
      page.getByRole("button", {
        name: lang === "en" ? "Done" : "完成",
        exact: true,
      }),
    );
    await page.reload();
    await page.getByText("Read server and DNS", { exact: true }).waitFor();
    const keys = await (await f.request("/api-keys", "alice")).json();
    const key = keys.items.find(
      (item: { name: string }) => item.name === "Read server and DNS",
    );
    assert.deepEqual([...key.scopes].sort(), ["dns:read", "machines:read"]);
    assert.deepEqual(key.resource_policy.dns_connections, {
      existing_ids: [],
      allow_create: false,
    });
    assert.equal(key.last_used_at, null);
    assert.deepEqual(key.resource_policy.machines.existing_ids, [machine.id]);
    await activateWithKeyboard(
      page.getByRole("button", {
        name: lang === "en" ? "Resource IDs" : "查看资源 ID",
        exact: true,
      }),
    );
    await page.getByText(machine.id, { exact: true }).waitFor();
    await page
      .getByText("Selected automation server", { exact: true })
      .waitFor();
    await page
      .getByText(
        lang === "en"
          ? "No existing resources selected."
          : "未授权任何已有资源。",
        { exact: true },
      )
      .waitFor();
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        `automation-created-${lang}.png`,
      ),
      fullPage: true,
    });
    const expand = page.getByRole("button", {
      name: lang === "en" ? "Resource IDs" : "查看资源 ID",
      exact: true,
    });
    await activateWithKeyboard(expand);
    const directoryURL = "**/api/v1/machines";
    await page.route(directoryURL, (route: DirectoryRoute) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "storage_unavailable",
            message: "Unavailable",
            retryable: true,
          },
        }),
      }),
    );
    await activateWithKeyboard(expand);
    await page
      .getByText(
        lang === "en"
          ? "Could not refresh resource names. Previous names are hidden."
          : "资源名称刷新失败，已隐藏旧名称。",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      await page
        .getByText("Selected automation server", { exact: true })
        .count(),
      0,
    );
    await page.unroute(directoryURL);
    await activateWithKeyboard(
      page.getByRole("button", {
        name: lang === "en" ? "Retry names" : "重新读取名称",
        exact: true,
      }),
    );
    await page
      .getByText("Selected automation server", { exact: true })
      .waitFor();
    await activateWithKeyboard(expand);
    await page.route(directoryURL, (route: DirectoryRoute) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], next_cursor: null }),
      }),
    );
    await activateWithKeyboard(expand);
    await page
      .getByText(
        lang === "en"
          ? "Not in the currently accessible directory"
          : "当前可访问目录中不可见",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      await page
        .getByText("Selected automation server", { exact: true })
        .count(),
      0,
    );
    await page.getByText(machine.id, { exact: true }).waitFor();
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        "automation-unavailable-" + lang + ".png",
      ),
      fullPage: true,
    });
    await page.unroute(directoryURL);
    assert.deepEqual(errors, []);
    await assertAuditSurface(page);
    await context.close();
  });
}
