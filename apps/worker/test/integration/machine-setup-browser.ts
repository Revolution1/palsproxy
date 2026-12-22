import { activateWithKeyboard, assertAuditSurface, launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";


test("server creation continues into setup and lost responses retry the same creation", async (t) => {
  const origin = "https://panel.example.test",
    f = await circleFixture(t, { runtime: true, origin });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    const create = en ? "Add server" : "添加服务器";
    await page.goto(origin + "/#/machines");
    await activateWithKeyboard(
      page.getByRole("button", { name: create, exact: true }),
    );
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox").fill("Setup " + lang);
    const keys: string[] = [];
    if (en)
      await page.route("**/api/v1/machines", async (route: any) => {
        const req = route.request();
        if (req.method() !== "POST") return route.fallback();
        keys.push((await req.allHeaders())["idempotency-key"]);
        if (keys.length > 1) return route.fallback();
        const result = await f.dispatch(req.url(), {
          method: "POST",
          headers: await req.allHeaders(),
          body: req.postData(),
        });
        assert.equal(result.status, 201);
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "internal_error",
              message: "Unavailable",
              retryable: true,
            },
          }),
        });
      });
    await activateWithKeyboard(
      dialog.getByRole("button", { name: create, exact: true }),
    );
    if (en) {
      await dialog
        .getByText(
          "Creation is unconfirmed and the name is preserved. Retry verifies the same request without creating a duplicate server.",
        )
        .waitFor();
      assert.equal(await dialog.getByRole("textbox").isDisabled(), true);
      await activateWithKeyboard(
        dialog.getByRole("button", { name: create, exact: true }),
      );
    }
    await page.waitForURL(/#\/machines\/[a-f0-9-]+$/);
    if (en) {
      assert.equal(keys.length, 2);
      assert.equal(keys[0], keys[1]);
    }
    const id = page.url().split("/machines/")[1];
    const machines = await (await f.request("/machines", "alice")).json();
    assert.equal(
      machines.items.filter((m: any) => m.name === "Setup " + lang).length,
      1,
    );
    const region = page.getByRole("region", {
      name: en ? "Connect and run the server" : "接入与托管运行",
      exact: true,
    });
    await region.waitFor();
    assert.equal(await page.getByText(en ? "Awaiting pairing" : "等待配对", { exact: true }).count(), 1);
    assert.equal(await page.getByRole("region", { name: en ? "Needs attention" : "需要关注", exact: true }).count(), 0);
    const guide = region.getByRole("button", { name: en ? "View setup steps" : "查看接入步骤", exact: true });
    assert.equal(await guide.getAttribute("aria-expanded"), "false");
    await activateWithKeyboard(guide);
    const bundled = process.env.PALSPROXY_TEST_BUNDLED_AGENT !== "0";
    if (bundled) {
      assert.equal(await region.locator("ol > li").count(), 3);
      assert((await region.textContent()).includes("SSH"));
    } else assert((await region.textContent()).includes(id));
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `machine-setup-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    await activateWithKeyboard(guide);
    assert.equal(await guide.getAttribute("aria-expanded"), "false");
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      true,
      "setup must fit the viewport",
    );
    await activateWithKeyboard(
      region.getByRole("button", {
        name: en ? "Pair Agent" : "配对 Agent",
        exact: true,
      }),
    );
    await activateWithKeyboard(
      page
        .getByRole("dialog")
        .getByRole("button", {
          name: en ? "Generate pairing token" : "生成配对令牌",
          exact: true,
        }),
    );
    const tokenField = page.locator("#machine-pair-token");
    await tokenField.waitFor();
    if (bundled) {
      assert(await tokenField.evaluate((el: Element) => el instanceof HTMLTextAreaElement && el.readOnly));
      await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", { value: {
          writeText: async (command: string) => {
            const field = document.querySelector<HTMLTextAreaElement>("#machine-pair-token")!;
            if (command.includes(location.origin + "/api/install/agent.sh") &&
                command.split(location.origin).length === 2 &&
                command === field.value && command.includes("| bash -s --") && !command.includes("mktemp"))
              document.body.dataset.installCopied = "yes";
          },
        } });
      });
      await page.getByRole("button", { name: en ? "Copy install command" : "复制安装命令" }).click();
      assert.equal(await page.locator("body").getAttribute("data-install-copied"), "yes");
    }
    const value = await tokenField.inputValue();
    const token = bundled ? value.match(/pe_[A-Za-z0-9_-]{64}/)?.[0] : value;
    assert(token && (!bundled || (!value.includes(id) && value.endsWith("| bash -s -- '" + token + "'"))));
    assert.equal(Buffer.from(token.slice(3), "base64url").subarray(0, 16).toString("hex"), id.replaceAll("-", ""));
    const machineToken = "pm_" + (en ? "b" : "a").repeat(64);
    assert.equal(
      (
        await f.request(
          "/agent/enroll",
          "unknown",
          "POST",
          { machine_token: machineToken },
          { Authorization: "Bearer " + token },
        )
      ).status,
      200,
    );
    await page.keyboard.press("Escape");
    const boot = crypto.randomUUID();
    for (const [index, core] of ["not_configured", "running"].entries()) {
      assert.equal(
        (
          await f.request(
            "/agent/heartbeat",
            "unknown",
            "POST",
            {
              boot_id: boot,
              sequence: index + 1,
              sampled_at: new Date().toISOString(),
              agent_version: "test",
              applied_revision: 0,
              core_state: core,
            },
            { Authorization: "Bearer " + machineToken },
          )
        ).status,
        200,
      );
      await activateWithKeyboard(
        page
          .getByRole("button", { name: en ? "Refresh" : "刷新", exact: true })
          .first(),
      );
      await region
        .getByText(
          core === "running"
            ? en
              ? "Current core runtime reported"
              : "Agent 已确认内核运行中"
            : en
              ? "Diagnostic heartbeat only"
              : "仅诊断心跳，未托管运行",
          { exact: true },
        )
        .waitFor();
    }
    await page.reload();
    await region.waitFor();
    await assertAuditSurface(page);
    await context.close();
    if (
      process.env.PALSPROXY_DEMO_URL &&
      process.env.PALSPROXY_SCREENSHOT_DIR
    ) {
      const demo = await browser.newContext({
        viewport: en
          ? { width: 390, height: 844 }
          : { width: 1440, height: 1000 },
      });
      const demoPage = await demo.newPage();
      await demoPage.goto(process.env.PALSPROXY_DEMO_URL + "/#/machines/tokyo");
      await demoPage
        .getByRole("heading", { name: "东京服务器", exact: true })
        .waitFor();
      await demoPage.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          "machine-setup-demo-" + lang + ".png",
        ),
        fullPage: true,
        animations: "disabled",
      });
      await demo.close();
    }
  }
});
