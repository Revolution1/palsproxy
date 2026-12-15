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
  test(`automation guidance and current member key ${lang}`, async (t) => {
    const origin = "http://127.0.0.1:18827";
    const f = await circleFixture(t, { runtime: true, origin,
      github: { GITHUB_CLIENT_ID: "test-client", GITHUB_CLIENT_SECRET: "test-secret" },
    });
    await f.db.prepare("UPDATE sessions SET created_at=created_at-700").run();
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
      ? ["Sources", "Subscriptions", "Routing library", "Endpoints"]
      : ["来源", "订阅", "分流方案库", "代理入口"]) {
      await activateWithKeyboard(page.getByRole("tab", { name, exact: true }));
      assert.equal(
        await page.getByRole("tabpanel").locator("blockquote").count(),
        1,
      );
    }
    await page.waitForURL(/task=machines/);
    await page.reload();
    await page.getByRole("tab", {
      name: lang === "en" ? "Endpoints" : "代理入口", selected: true, exact: true,
    }).waitFor();
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        `automation-${lang}.png`,
      ),
      fullPage: true,
    });
    const policyUrl = origin + "/api/v1/me/access";
    await page.route(policyUrl, (route: DirectoryRoute) => route.fulfill({
      status: 503, contentType: "application/json",
      body: JSON.stringify({ error: { code: "storage_unavailable" } }),
    }));
    await activateWithKeyboard(
      page.getByRole("button", {
        name: lang === "en" ? "Create key" : "创建密钥",
        exact: true,
      }),
    );
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("alert").waitFor();
    await page.locator("#key-name").fill("Pending key");
    assert.equal(await dialog.getByRole("button", { name: lang === "en" ? "Verify with GitHub" : "通过 GitHub 验证身份", exact: true }).isDisabled(), true);
    await page.unroute(policyUrl);
    await activateWithKeyboard(dialog.getByRole("button", { name: lang === "en" ? "Check again" : "重新检查", exact: true }));
    await page.locator("#key-validity").waitFor();
    assert.equal(await page.locator("#key-name").inputValue(), "Pending key");
    assert.equal(await dialog.getByRole("checkbox").count(), 0);
    assert.equal(await dialog.getByRole("combobox").count(), 1);
    await dialog.getByRole("combobox").click();
    await page.getByRole("option").first().click();
    const validity = await dialog.getByRole("combobox").innerText();
    const verify = dialog.getByRole("button", {name: lang === "en" ? "Verify with GitHub" : "通过 GitHub 验证身份"});
    await verify.waitFor();
    await page.screenshot({ path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp", `verify-key-${lang}.png`) });
    // Stand in for the external provider. The Worker test exercises the real callback service.
    await page.route("https://github.com/login/oauth/authorize**", async (route: any) => {
      await f.db.prepare("UPDATE sessions SET created_at=created_at+700").run();
      await route.fulfill({ status: 200, contentType: "text/html", body: `<a href="${origin}/#/automation?keyAuth=ok">Confirm identity</a>` });
    });
    await activateWithKeyboard(verify);
    await page.getByText("Confirm identity").click();
    await dialog.getByRole("button", {name: lang === "en" ? "Create key" : "创建密钥", exact:true}).waitFor();
    assert.equal(await page.locator("#key-name").inputValue(), "Pending key");
    assert.equal(await page.getByRole("alertdialog").count(), 0);
    assert.equal(await dialog.getByRole("combobox").innerText(), validity);
    const issued = page.waitForResponse((response: any) =>
      response.request().method() === "POST" && new URL(response.url()).pathname === "/api/v1/api-keys",
    );
    await activateWithKeyboard(dialog.getByRole("button", {
      name: lang === "en" ? "Create key" : "创建密钥", exact: true,
    }));
    const result = await issued;
    assert.equal(result.status(), 201);
    assert.equal(result.request().postDataJSON().expires_in_days, 1);
    assert.deepEqual(Object.keys(result.request().postDataJSON()).sort(), ["expires_in_days", "name"]);
    await dialog.getByRole("textbox", {name: lang === "en" ? "Key secret" : "密钥原文", exact: true}).waitFor();
    await activateWithKeyboard(dialog.getByRole("button", {name: lang === "en" ? "Done" : "完成", exact: true}));
    await page.reload();
    await page.getByText("Pending key", {exact: true}).waitFor();
    const keys = await (await f.request("/api-keys", "alice")).json();
    const key = keys.items.find((item: {name: string}) => item.name === "Pending key");
    assert(key);
    assert.equal(Object.hasOwn(key, "scopes"), false);
    assert.equal(Object.hasOwn(key, "resource_policy"), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const row = page.getByRole("row").filter({ hasText: "Pending key" });
    await page.getByRole("table").screenshot({
      path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp", `keys-${lang}.png`),
    });
    for (const label of lang === "en" ? ["Revoke", "Delete"] : ["撤销", "删除"]) {
      await activateWithKeyboard(row.getByRole("button", { name: label, exact: true }));
      await activateWithKeyboard(page.getByRole("alertdialog").getByRole("button", { name: label, exact: true }));
    }
    await row.waitFor({ state: "detached" });
    assert.equal((await (await f.request("/api-keys", "alice")).json()).items.some((item: {id: string}) => item.id === key.id), false);
    assert.deepEqual(errors, []);
    await assertAuditSurface(page);
    await context.close();
  });
}
