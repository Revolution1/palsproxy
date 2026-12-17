import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import { AuthService } from "../../src/services/auth.ts";

test("one subscription offers fixed format addresses and previews at desktop and mobile widths", async (t) => {
  const origin = "http://127.0.0.1:18912";
  const f = await circleFixture(t, { runtime: true, origin });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const firstVisit = await spaContext(browser, f, origin, "zh-CN");
  try {
    const page = await firstVisit.newPage();
    await page.goto(origin + "/#/subscriptions");
    const first = page.locator("section").filter({
      has: page.getByRole("heading", { name: "创建第一份订阅", exact: true }),
    });
    await first.locator('a[href="#/sources/new"]').waitFor();
    await page.goto(origin + "/#/machines");
    await page.getByText("想提供自建线路时，添加服务器并配对 Agent。导入或使用朋友分享的线路无需接入服务器。", { exact: true }).waitFor();
    assert.equal(await page.locator("#machine-search").count(), 0);
  } finally {
    await firstVisit.close();
  }

  const sourceResponse = await f.request("/sources", "alice", "POST", {
    kind: "manual",
    name: "Format choices",
    nodes: [{ name: "Everyday route", protocol: "trojan", server: "fixture.invalid", sni: "fixture.invalid", port: 443, password: "synthetic-fixture" }],
  });
  assert.equal(sourceResponse.status, 201);
  const source = await sourceResponse.json();
  const response = await f.request("/subscriptions", "alice", "POST", {
    name: "Travel configuration",
    inputs: [{
      source_id: source.id,
      required: true,
      selector: { mode: "rules", protocols: ["trojan", "ss", "vless"] },
    }],
  });
  assert.equal(response.status, 201);
  const subscription = await response.json();
  for (const language of ["zh-CN", "en"]) {
    const context = await spaContext(browser, f, origin, language);
    try {
      const page = await context.newPage();
      if (language === "en") await page.clock.install();
      await page.goto(origin + "/#/subscriptions/" + subscription.id);
      const panel = page.locator(".subscription-link-panel");
      const format = panel.getByRole("combobox");
      await format.click();
      const menu = page.getByRole("listbox");
      const logos = menu.locator("img");
      assert.equal(await logos.count(), 11);
      await logos.evaluateAll(async (images: HTMLImageElement[]) =>
        Promise.all(images.map((image) => image.decode())),
      );
      assert.ok(await menu.evaluate((element: HTMLElement) =>
        element.getBoundingClientRect().left >= 0 &&
        element.getBoundingClientRect().right <= innerWidth &&
        Array.from(element.querySelectorAll('[role="option"]')).every(
          (row) => row.scrollWidth <= row.clientWidth && row.clientHeight <= 52,
        ),
      ));
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await menu.screenshot({ path: join(process.env.PALSPROXY_SCREENSHOT_DIR, `format-menu-${language}.png`), animations: "disabled" });
      await page.getByRole("option", { name: "Surge", exact: true }).click();
      await panel.getByRole("button",{name:language==="en"?"More actions":"更多操作"}).click();
      const show = page.getByRole("menuitem", { name: language === "en" ? /show link/i : /显示链接/ });
      await show.click();
      const disclosure = page.getByRole("dialog");
      const first = new URL(await disclosure.locator("input[readonly]").inputValue());
      await page.keyboard.press("Escape");
      await disclosure.waitFor({ state: "hidden" });
      await format.click();
      await page.getByRole("option", { name: "sing-box", exact: true }).click();
      await panel.getByRole("button",{name:language==="en"?"More actions":"更多操作"}).click();
      await show.click();
      const second = new URL(await disclosure.locator("input[readonly]").inputValue());
      assert.equal(first.pathname, second.pathname);
      assert.equal(first.searchParams.get("target"), "surge");
      assert.equal(second.searchParams.get("target"), "sing-box");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await disclosure.getByRole("button", { name: language === "en" ? /hide link/i : /隐藏链接/ }).click();
      await panel.getByRole("button", { name: language === "en" ? /subscription qr code/i : /订阅二维码/ }).click();
      const qr = page.getByRole("dialog");
      await qr.locator("svg").first().waitFor();
      await page.keyboard.press("Escape");
      await qr.waitFor({ state: "hidden" });
      await page.getByRole("button",{name:language==="en"?"History and troubleshooting":"更新记录与故障排查"}).click();
      await page.getByRole("button", { name: language === "en" ? /view generated configuration/i : /查看生成配置/ }).click();
      const preview = page.getByRole("dialog");
      await preview.getByRole("combobox").click();
      await page.getByRole("option", { name: "sing-box", exact: true }).click();
      await preview.locator("pre").waitFor();
      assert.match(await preview.locator("pre").innerText(), /"outbounds"/);
      await page.keyboard.press("Escape");
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({ path: join(process.env.PALSPROXY_SCREENSHOT_DIR, `formats-${language}.png`), animations: "disabled" });
      if (language === "en") {
        await panel.getByRole("button",{name:"More actions"}).click();
        await page.getByRole("menuitem", { name: "Rename", exact: true }).first().click();
        const name = page.getByRole("textbox", { name: "Subscription name", exact: true });
        await name.fill("Draft after a failed session refresh");
        const failed = page.waitForResponse((response: { url(): string; status(): number }) =>
          response.url().endsWith("/api/v1/auth/session") && response.status() === 503,
        );
        await page.route("**/api/v1/auth/session", (route: { fulfill(input: { status: number; contentType: string; body: string }): Promise<void> }) =>
          route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: { code: "storage_unavailable", message: "Temporary failure" } }),
          }),
        );
        await page.clock.fastForward(61_000);
        await failed;
        assert.equal(await name.inputValue(), "Draft after a failed session refresh");

        await page.unroute("**/api/v1/auth/session");
        const auth = await AuthService.create(f.env);
        await auth.logout(f.cookies.alice.split("=")[1]);
        await page.clock.fastForward(61_000);
        await page.getByRole("heading", { name: "Sign in to your circle" }).waitFor();
        assert.equal(await name.count(), 0);
        assert.equal(await panel.count(), 0);
      }
    } finally {
      await context.close();
    }
  }
});

test("desktop copy and QR show format exclusions and separate upstream account readings", async (t) => {
  const origin = "http://127.0.0.1:18912";
  const expiresAt = Math.floor(Date.now() / 1000) + 30 * 86_400;
  const f = await circleFixture(t, {
    runtime: true,
    origin,
    outboundService: async (request: Request) => {
      const host = new URL(request.url).hostname;
      const usage: Record<string, string> = {
        "first.example.invalid": `upload=1073741824; download=2147483648; total=10737418240; expire=${expiresAt}`,
        "second.example.invalid": `upload=1073741824; download=4294967296; total=21474836480; expire=${expiresAt + 365 * 86_400}`,
      };
      return new Response("trojan://fixture-password@" + host + ":443#Daily", {
        headers: usage[host] ? { "Subscription-Userinfo": usage[host] } : {},
      });
    },
  });
  const saved = await f.request("/sources", "alice", "POST", {
    name: "Special routes",
    kind: "manual",
    nodes: [{
      name: "Office TUIC", protocol: "tuic", port: 443, server: "node.example.invalid",
      password: "synthetic", uuid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", sni: "node.example.invalid",
    }],
  });
  assert.equal(saved.status, 201);
  const special = (await saved.json()).id;
  const inputs = [{ source_id: special, required: false, selector: { mode: "all" } }];
  for (const host of ["first", "second", "unknown"]) {
    const created = await f.request("/sources", "alice", "POST", {
      name: host, kind: "subscription_url", url: "https://" + host + ".example.invalid/sub",
    });
    assert.equal(created.status, 201);
    const id = (await created.json()).id;
    await assertEventuallySynced(id);
    inputs.push({ source_id: id, required: false, selector: { mode: "all" } });
  }
  async function assertEventuallySynced(id: string) {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const source = await (await f.request("/sources/" + id, "alice")).json();
      if (source.remote.sync.state === "succeeded") return;
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    assert.fail("fixture URL source did not sync");
  }
  async function save(name: string, selections: typeof inputs) {
    const response = await f.request("/subscriptions", "alice", "POST", { name, inputs: selections });
    assert.equal(response.status, 201);
    return (await response.json()).id;
  }
  const mixed = await save("Daily and office", inputs);
  const onlyOffice = await save("Office only", inputs.slice(0, 1));
  const requiredOffice = await save("Office required", [{ ...inputs[0], required: true }, inputs[1]]);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang);
    try {
      // Do not put a subscription credential on the host clipboard.
      await context.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {} } });
      });
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      await page.setViewportSize({ width: 1440, height: 1000 });
      let previewReads = 0;
      page.on("request", (req: { url(): string }) => {
        if (req.url().endsWith("/configuration-preview")) previewReads++;
      });
      await page.goto(origin + "/#/subscriptions/" + mixed);
      await page.getByRole("button",{name:en?"Manage sources":"管理来源",exact:true}).click();
      const overview = page.locator('[data-slot="source-usage"]');
      const panel = page.locator(".subscription-link-panel");
      const sourceRows = overview.locator("li");
      for (const [source, amount] of [["first", "3 GiB / 10 GiB"], ["second", "5 GiB / 20 GiB"], ["unknown", en ? "Upstream did not report this value" : "上游未提供"]]) {
        const row = sourceRows.filter({ has: page.getByText(source, { exact: true }) });
        await row.getByText(amount, { exact: false }).first().waitFor();
        await row.getByText(en ? /Last read:/ : /最后读取于/).waitFor();
      }
      if (process.env.PALSPROXY_SCREENSHOT_DIR) {
        await sourceRows.filter({ has: page.getByText("first", { exact: true }) }).locator("..").screenshot({
          path: join(process.env.PALSPROXY_SCREENSHOT_DIR, "upstream-accounts-" + lang + ".png"),
        });
      }
      await page.keyboard.press("Escape");
      await overview.waitFor({state:"hidden"});
      const choose = async (target: string) => {
        await panel.getByRole("combobox").click();
        await page.getByRole("option", { name: target, exact: true }).click();
      };
      const copy = panel.getByRole("button", { name: en ? /^Copy .* link$/ : /^复制 .* 链接$/ });
      const copied = panel.getByRole("button", { name: en ? "Copied" : "已复制", exact: true });
      await choose("Surge");
      assert.equal(previewReads, 0, "idle format selectors must not run previews");
      await copy.click();
      await copied.waitFor();
      await panel.getByText("Office TUIC · tuic", { exact: true }).waitFor();
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({ path: join(process.env.PALSPROXY_SCREENSHOT_DIR, "copy-compatibility-" + lang + ".png") });
      const qr = panel.getByRole("button", { name: en ? "Subscription QR code" : "订阅二维码", exact: true });
      await qr.click();
      const dialog = page.getByRole("dialog");
      await dialog.getByText("Office TUIC · tuic", { exact: true }).waitFor();
      await dialog.locator('svg[width="240"]').waitFor();
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({ path: join(process.env.PALSPROXY_SCREENSHOT_DIR, "qr-compatibility-" + lang + ".png"), mask: [dialog.locator('svg[width="240"]')], maskColor: "#64748b" });
      await page.keyboard.press("Escape");
      for (const name of ["sing-box", "Mihomo Clash Verge Rev · Clash Meta"]) {
        await choose(name);
        const good = page.waitForResponse((r: { url(): string }) => r.url().endsWith("/configuration-preview"));
        await copy.click();
        assert.deepEqual((await (await good).json()).incompatible, []);
        assert.equal(await panel.getByText("Office TUIC · tuic", { exact: true }).count(), 0);
      }
      for (const [id, required] of [[onlyOffice, false], [requiredOffice, true]] as const) {
        await page.goto(origin + "/#/subscriptions/" + id);
        await choose("Surge");
        await copy.click();
        const alert = panel.getByRole("alert");
        await alert.getByText("Office TUIC · tuic", { exact: true }).waitFor();
        await alert.getByText(required ? (en ? /A required source/ : /必选来源的已选节点/) : (en ? /None of the selected nodes/ : /已选节点均不支持/)).waitFor();
        if (process.env.PALSPROXY_SCREENSHOT_DIR)
          await page.screenshot({ path: join(process.env.PALSPROXY_SCREENSHOT_DIR, (required ? "required-blocked-" : "all-blocked-") + lang + ".png") });
        const current = await (await f.request("/subscriptions/" + id + "/link", "alice")).json();
        const address = new URL(current.url);
        address.searchParams.set("target", "surge");
        const blocked = await f.dispatch(address.toString(), { method: "GET", headers: {} });
        assert.equal(blocked.status, 409);
        const body = await blocked.json();
        assert.equal(body.error.code, required ? "subscription_required_source" : "subscription_empty");
        assert.equal("incompatible" in body.error, false);
        assert.ok(!JSON.stringify(body).includes("Office TUIC"));
      }
    } finally {
      await context.close();
    }
  }
});

test("extended output choices in list, link, QR and redacted preview", async (t) => {
  const origin = "http://127.0.0.1:18912";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Travel",
      kind: "manual",
      nodes: [
        {
          name: "Tokyo 01",
          protocol: "anytls",
          server: "hidden.example.invalid",
          sni: "hidden.example.invalid",
          port: 443,
          password: "synthetic-password",
          client_fingerprint: "firefox",
          idle_session_check_interval: 30,
          idle_session_timeout: 45,
          min_idle_session: 2,
        },
        {
          name: "Tokyo 02",
          protocol: "vless",
          server: "hidden.example.invalid",
          port: 8443,
          sni: "hidden.example.invalid",
          password: crypto.randomUUID(),
          security: "tls",
          flow: "xtls-rprx-vision",
        },
      ],
    })
  ).json();
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", {
      name: "Travel",
      inputs: [{ source_id: source.id, required: true, selector: { mode: "all" } }],
    })
  ).json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang);
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text: string) => {
            document.body.dataset.lastFormat = new URL(text).searchParams.get("target") ?? "";
          },
        },
      });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(9000);
    const capture = async (name: string) => {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: join(process.env.PALSPROXY_SCREENSHOT_DIR, name + "-" + lang + ".png"),
          animations: "disabled",
        });
    };
    await page.goto(origin + "/#/subscriptions");
    const row = page.getByRole("article").first();
    await row.getByRole("combobox").click();
    await page.getByRole("option", { name: "JSON", exact: true }).waitFor({ state: "attached" });
    assert.equal(await page.getByRole("option").count(), 14);
    await capture("targets");
    await page.getByRole("option", { name: "Quantumult X", exact: true }).click();
    await row.getByRole("button", { name: en ? "Copy link" : "复制链接", exact: true }).click();
    await page.locator('body[data-last-format="quantumult-x"]').waitFor();
    const selected = row.getByRole("combobox");
    await selected.locator('img[src$="/quantumult-x.png"]').waitFor();
    assert.ok(await selected.getByText("Quantumult X", { exact: true }).evaluate(
      (label: HTMLElement) => label.scrollWidth <= label.clientWidth,
    ));
    await capture("selected");
    await row.getByRole("combobox").click();
    await page.getByRole("option", { name: "Surge (macOS)", exact: true }).click();
    const surge = page.waitForResponse((response: any) =>
      response.url().endsWith("/configuration-preview") &&
      response.request().postDataJSON().target === "surge-mac",
    );
    await row.getByRole("button", { name: en ? "Copy link" : "复制链接", exact: true }).click();
    const preview = await (await surge).json();
    assert.deepEqual(preview.incompatible, []);
    assert.equal(preview.routing.nodes, 2);
    assert.match(preview.conf, /= vless, .*flow=xtls-rprx-vision/);
    await page.locator('body[data-last-format="surge-mac"]').waitFor();
    assert.doesNotMatch(await row.innerText(), /idle-session|Tokyo 0[12]/);
    await page.goto(origin + "/#/subscriptions/" + sub.id);
    const panel = page.locator(".subscription-link-panel");
    await panel.getByRole("combobox").click();
    await page.getByRole("option", { name: "Loon", exact: true }).click();
    const requested = page.waitForRequest(
      (req: any) => req.url().endsWith("/configuration-preview") && req.postDataJSON().target === "loon",
    );
    await panel
      .getByRole("button", { name: en ? "Subscription QR code" : "订阅二维码", exact: true })
      .click();
    await requested;
    const dialog = page.getByRole("dialog");
    await dialog.locator('svg[width="240"]').waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page
      .getByRole("button", { name: en ? "History and troubleshooting" : "更新记录与故障排查" })
      .click();
    await page
      .getByRole("button", { name: en ? "View generated configuration" : "查看生成配置", exact: true })
      .click();
    await dialog.getByRole("combobox").click();
    await page.getByRole("option", { name: "URI", exact: true }).click();
    await dialog.locator("pre code").filter({ hasText: "anytls://REDACTED" }).waitFor();
    assert.doesNotMatch(await dialog.innerText(), /synthetic-password|hidden.example.invalid/);
    await capture("uri");
    const name = en ? "Download full configuration" : "下载完整配置";
    await dialog.getByRole("button", { name, exact: true }).click();
    const downloaded = page.waitForEvent("download");
    await page.getByRole("alertdialog").getByRole("button", { name, exact: true }).click();
    const file = await downloaded;
    assert.equal(file.suggestedFilename(), "Travel.txt");
    const stream = await file.createReadStream();
    let text = "";
    for await (const chunk of stream) text += chunk.toString();
    assert.ok(text.startsWith("anytls://synthetic-password@hidden.example.invalid:443?"));
    await file.delete();
    await page.getByRole("alertdialog").waitFor({ state: "hidden" });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    const advanced = page.locator("#subscription-advanced");
    await advanced.getByRole("button", { name: en ? "Developer options" : "开发者选项" }).click();
    await advanced.getByRole("combobox", { name: en ? "Output format" : "输出格式" }).click();
    await page.getByRole("option", { name: "V2Ray", exact: true }).click();
    await advanced.getByRole("button", { name: en ? "Preview node list" : "预览节点列表" }).click();
    await advanced.locator("ol li").filter({ hasText: "Tokyo 01" }).waitFor();
    assert.equal(await advanced.getByRole("table").count(), 0);
    await context.close();
  }
});
