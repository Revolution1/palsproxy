import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("resource denial hides cached titles, subscription secrets and active source editors", async (t) => {
  const origin = "http://127.0.0.1:18929",
    f = await circleFixture(t, { runtime: true, origin });
  const created = await f.request("/sources", "alice", "POST", {
    name: "Private recovery source",
    kind: "manual",
    nodes: [
      {
        name: "Node",
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        password: "synthetic",
        cipher: "aes-128-gcm",
      },
    ],
  });
  assert.equal(created.status, 201);
  const source = await created.json();
  const response = await f.request("/subscriptions", "alice", "POST", {
    name: "Private recovery subscription",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  });
  assert.equal(response.status, 201);
  const subscription = await response.json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(10000);
    const writes: string[] = [];
    page.on("request", (request: any) => {
      if (
        request.url().includes("/api/v1/") &&
        !["GET", "HEAD"].includes(request.method()) &&
        !(request.method()==="POST" && /^\/api\/v1\/subscriptions\/(preview|[a-f0-9-]+\/configuration-preview)$/.test(new URL(request.url()).pathname))
      )
        writes.push(request.url());
    });
    try {
      for (const resource of [
        { kind: "subscriptions", value: subscription },
        { kind: "sources", value: source },
      ]) {
        const endpoint = "/api/v1/" + resource.kind + "/" + resource.value.id,
          href = origin + "/#/" + resource.kind + "/" + resource.value.id;
        let denied = false,
          transient = false;
        await page.route("**" + endpoint, async (route: any) => {
          if (transient)
            return route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({
                request_id: crypto.randomUUID(),
                error: {
                  code: "internal_error",
                  message: "Unavailable",
                  retryable: true,
                  next_action: "retry",
                },
              }),
            });
          if (denied)
            return route.fulfill({
              status: 403,
              contentType: "application/json",
              body: JSON.stringify({
                request_id: crypto.randomUUID(),
                error: {
                  code: "forbidden",
                  message: "Unavailable",
                  retryable: false,
                  next_action: "request_access",
                },
              }),
            });
          return route.fallback();
        });
        await page.goto(href);
        await page
          .getByRole("heading", { name: resource.value.name, exact: true })
          .waitFor();
        if (resource.kind === "subscriptions") {
          await page.getByRole("button",{name:en?"More actions":"更多操作"}).click();
          await page
            .getByRole("button", {
              name: en ? "Show link" : "显示链接",
              exact: true,
            })
            .first()
            .click();
          await page
            .getByRole("textbox", {
              name: en ? "Private subscription link" : "私密订阅链接",
              exact: true,
            })
            .waitFor();
          await context.setOffline(true);
          await page.waitForFunction(() => !navigator.onLine);
          denied = true;
          const reloaded = page.waitForResponse(
            (response: any) =>
              new URL(response.url()).pathname === endpoint &&
              response.status() === 403,
          );
          await context.setOffline(false);
          await reloaded;
        } else {
          await page.goto(origin + "/#/activity");
          await page.getByRole("heading", { level: 1 }).waitFor();
          denied = true;
          await page.goto(href);
        }
        await page.getByRole("alert").first().waitFor();
        assert.equal(
          await page
            .getByRole("textbox", {
              name: en ? "Private subscription link" : "私密订阅链接",
              exact: true,
            })
            .count(),
          0,
          "disclosed subscription link remains after access denial",
        );
        assert.equal(
          await page
            .getByRole("heading", { name: resource.value.name, exact: true })
            .count(),
          0,
          "cached title remains after access denial",
        );
        assert.equal(
          await page
            .getByRole("button", {
              name: en ? "Copy Mihomo link" : "复制 Mihomo 链接",
              exact: true,
            })
            .count(),
          0,
          "subscription action remains after access denial",
        );
        denied = false;
        await page
          .getByRole("button", {
            name: en ? "Check again" : "重新检查",
            exact: true,
          })
          .first()
          .click();
        await page
          .getByRole("heading", { name: resource.value.name, exact: true })
          .waitFor();
        if (resource.kind === "sources") {
          await page.getByRole("button", { name: en ? "More actions" : "更多操作", exact: true }).click();
          await page.getByRole("menuitem", {
              name: en ? "Edit name and purposes" : "编辑名称和用途",
              exact: true,
            })
            .click();
          await page.locator("#source-edit-name").fill("Unsaved private draft");
          await context.setOffline(true);
          await page.waitForFunction(() => !navigator.onLine);
          transient = true;
          const failed = page.waitForResponse(
            (response: any) =>
              new URL(response.url()).pathname === endpoint &&
              response.status() === 503,
          );
          await context.setOffline(false);
          await failed;
          assert.equal(
            await page.locator("#source-edit-name").inputValue(),
            "Unsaved private draft",
            "temporary read failure discarded draft",
          );
          await page.getByRole("alert").first().waitFor();
          const save = page.getByRole("button", {
            name: en ? "Save" : "保存",
            exact: true,
          });
          assert.equal(await save.isDisabled(), true);
          if (process.env.PALSPROXY_SCREENSHOT_DIR)
            await page.screenshot({
              path: resolve(
                process.env.PALSPROXY_SCREENSHOT_DIR,
                "source-editor-read-error-" + lang + ".png",
              ),
              fullPage: true,
              animations: "disabled",
            });
          transient = false;
          await page
            .getByRole("button", {
              name: en ? "Check again" : "重新检查",
              exact: true,
            })
            .first()
            .click();
          await page.waitForFunction(
            () => !document.querySelector('[role="alert"]'),
          );
          assert.equal(
            await page.locator("#source-edit-name").inputValue(),
            "Unsaved private draft",
          );
          assert.equal(await save.isDisabled(), false);
          await context.setOffline(true);
          await page.waitForFunction(() => !navigator.onLine);
          denied = true;
          const read = page.waitForResponse(
            (response: any) =>
              new URL(response.url()).pathname === endpoint &&
              response.status() === 403,
          );
          await context.setOffline(false);
          await read;
          await page.getByRole("alert").first().waitFor();
          assert.equal(
            await page.locator("#source-edit-name").count(),
            0,
            "revoked source editor remains visible",
          );
          if (process.env.PALSPROXY_SCREENSHOT_DIR)
            await page.screenshot({
              path: resolve(
                process.env.PALSPROXY_SCREENSHOT_DIR,
                "resource-access-denied-" + lang + ".png",
              ),
              fullPage: true,
              animations: "disabled",
            });
          denied = false;
          await page
            .getByRole("button", {
              name: en ? "Check again" : "重新检查",
              exact: true,
            })
            .first()
            .click();
          await page
            .getByRole("heading", { name: source.name, exact: true })
            .waitFor();
          assert.equal(
            await page.locator("#source-edit-name").count(),
            0,
            "restored access reopens the old editor",
          );
        }
      }
      assert.deepEqual(writes, []);
    } finally {
      await page.close();
      await context.unrouteAll({ behavior: "wait" });
      await context.close();
    }
  }
});
