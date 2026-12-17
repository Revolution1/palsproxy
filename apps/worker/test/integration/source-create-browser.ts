import { activateWithKeyboard, launchBrowser, spaContext, assertAuditSurface } from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";


test("source creation preserves kind drafts, validates hidden advanced fields and confirms a lost response without duplicate resources", async (t) => {
  const origin = "http://127.0.0.1:18803",
    f = await circleFixture(t, { runtime: true, origin }),
    browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors: string[] = [],
      requests: { input: any; key: string }[] = [];
    let savedId = "",
      drop = true;
    page.on("pageerror", (e: Error) => errors.push(e.message));
    await page.route(origin + "/api/v1/sources", async (route: any) => {
      const req = route.request();
      if (req.method() !== "POST") return route.fallback();
      const headers = await req.allHeaders();
      requests.push({
        input: req.postDataJSON(),
        key: headers["idempotency-key"],
      });
      if (!drop) return route.fallback();
      drop = false;
      const response = await f.dispatch(req.url(), {
        method: req.method(),
        headers,
        body: req.postData(),
      });
      assert.equal(response.status, 201);
      savedId = (await response.json()).id;
      return route.abort("failed");
    });
    await page.goto(`${origin}/#/sources/new`);
    const save = page.getByRole("button", {
        name: en ? "Save source" : "保存来源",
        exact: true,
      }),
      name = page.getByRole("textbox", {
        name: en ? "Source name" : "来源名称",
        exact: true,
      });
    await activateWithKeyboard(save);
    assert.equal(requests.length, 0);
    assert.equal(await name.getAttribute("aria-invalid"), "true");
    await name.fill("Create recovery " + lang);
    const hiddenURL =
      "http://private.example.invalid/sub?token=synthetic-inactive-url-" + lang;
    await page.locator("#upstream-url").fill(hiddenURL);
    const choose = async (label: string) => {
      await activateWithKeyboard(
        page.getByRole("button", { name: label, exact: true }),
      );
    };
    await choose(en ? "Enter nodes manually" : "手动填写节点");
    await page
      .getByRole("textbox", {
        name: en ? "Node name" : "节点名称",
        exact: true,
      })
      .fill("Synthetic create node");
    await page
      .getByRole("textbox", {
        name: en ? "Server address" : "服务器地址",
        exact: true,
      })
      .fill("edge.example.invalid");
    await page
      .getByLabel(en ? "Node password" : "节点密码", { exact: true })
      .fill("synthetic-create-browser-" + lang);
    const port = page.getByRole("spinbutton", {
      name: en ? "Port" : "端口",
      exact: true,
    });
    await port.fill("0");
    await activateWithKeyboard(save);
    assert.equal(requests.length, 0);
    assert.equal(await port.getAttribute("aria-invalid"), "true");
    await port.fill("443");
    await choose(en ? "Import subscription URL" : "导入订阅链接");
    assert.equal(await page.locator("#upstream-url").inputValue(), hiddenURL);
    await choose(en ? "Enter nodes manually" : "手动填写节点");
    assert.equal(
      await page
        .getByLabel(en ? "Node password" : "节点密码", { exact: true })
        .inputValue(),
      "synthetic-create-browser-" + lang,
    );
    const policy = page.getByRole("button", {
      name: en ? "Optional: distribution IP policy" : "可选：分发 IP 策略",
      exact: true,
    });
    await activateWithKeyboard(policy);
    await page
      .getByRole("checkbox", {
        name: en ? "Limit subscription download IPs" : "启用订阅下载 IP 限制",
        exact: true,
      })
      .check();
    const max = page.getByRole("spinbutton", {
      name: en ? "Maximum distinct download IPs" : "最多不同下载 IP 数",
      exact: true,
    });
    await max.fill("0");
    await activateWithKeyboard(policy);
    await activateWithKeyboard(save);
    await max.waitFor();
    assert.equal(requests.length, 0);
    assert.equal(await max.getAttribute("aria-invalid"), "true");
    await max.fill("5");
    const record = page.getByRole("button", {
      name: en ? "Monthly cost and traffic record" : "月度成本与流量记录",
      exact: true,
    });
    await activateWithKeyboard(record);
    const cost = page.getByRole("spinbutton", {
      name: en ? "Monthly cost" : "月度成本",
      exact: true,
    });
    await cost.fill("-1");
    await activateWithKeyboard(record);
    await activateWithKeyboard(save);
    await cost.waitFor();
    assert.equal(requests.length, 0);
    assert.equal(await cost.getAttribute("aria-invalid"), "true");
    await cost.fill("0");
    // Leaving is a draft decision, and cancelling it performs no write.
    await activateWithKeyboard(
      page.getByRole("button", { name: en ? "Cancel" : "取消", exact: true }),
    );
    await activateWithKeyboard(
      page.getByRole("alertdialog").getByRole("button", {
        name: en ? "Keep editing" : "继续编辑",
        exact: true,
      }),
    );
    assert.equal(requests.length, 0);
    await activateWithKeyboard(save);
    const retry = page.getByRole("button", {
      name: en ? "Retry the same request" : "重试同一请求",
      exact: true,
    });
    await retry.waitFor();
    assert.ok(savedId);
    assert.equal(requests.length, 1);
    assert.equal(await name.inputValue(), "Create recovery " + lang);
    assert.equal(await name.isDisabled(), true);
    assert.equal("url" in requests[0].input, false);
    assert.equal(JSON.stringify(requests[0].input).includes(hiddenURL), false);
    assert.equal(requests[0].input.sharing.visibility, "private");
    assert.equal(requests[0].input.distribution.max_unique_ips, 5);
    if (process.env.PALSPROXY_SCREENSHOT_DIR) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-create-recovery-${lang}.png`,
        ),
        fullPage: true,
      });
    }
    await activateWithKeyboard(retry);
    await page.waitForURL(new RegExp("#/sources/" + savedId + "$"));
    assert.equal(requests.length, 2);
    assert.equal(requests[0].key, requests[1].key);
    assert.deepEqual(requests[0].input, requests[1].input);
    assert.equal(
      await f.db
        .prepare("SELECT COUNT(*) n FROM source_snapshots WHERE source_id=?")
        .bind(savedId)
        .first("n"),
      1,
    );
    const current = await (
      await f.request(`/sources/${savedId}`, "alice")
    ).json();
    assert.equal(current.record.monthly_cost, 0);
    const key = await f.createKey("alice");
    assert.deepEqual(
      await (await f.request("/sources/" + savedId, key.token)).json(),
      current,
    );
    const renamed = "Maintained via API " + lang;
    const edit = await f.request(
      "/sources/" + savedId,
      key.token,
      "PATCH",
      {
        name: renamed,
        sharing: current.sharing,
        record: current.record,
        status: current.status,
      },
      { "If-Match": JSON.stringify(String(current.revision)) },
    );
    assert.equal(edit.status, 200, await edit.clone().text());
    await page.reload();
    await page.getByRole("heading", { name: renamed, exact: true }).waitFor();
    const afterKey = await (
      await f.request("/sources/" + savedId, key.token)
    ).json();
    assert.deepEqual(
      afterKey,
      await (await f.request("/sources/" + savedId, "alice")).json(),
    );
    assert.deepEqual(afterKey.nodes, current.nodes);
    assert.deepEqual(afterKey.record, current.record);

    const budget = await (
      await f.request(`/sources/${savedId}/distribution`, "alice")
    ).json();
    assert.equal(budget.enabled, true);
    assert.equal(budget.max_unique_ips, 5);
    assert.equal(budget.active_ip_count, 0);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.deepEqual(errors, []);
    await assertAuditSurface(page);
    await context.close();
  }
});

test("paste subscription content inline, recover from bad input and use the resulting source", async (t) => {
  const origin = "http://127.0.0.1:18803";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(origin + "/#/subscriptions/new");
    const draft = page.getByRole("textbox", { name: en ? "Subscription name" : "订阅名称", exact: true });
    await draft.fill("Draft " + lang);
    await page.getByRole("button", { name: en ? "Add source" : "添加来源", exact: true }).click();
    const dialog = page.getByRole("dialog");
    let writes = 0;
    page.on("request", (req: any) => {
      if (req.method() === "POST" && req.url().endsWith("/api/v1/sources")) writes++;
    });
    const sourceName = en ? "Travel" : "旅行";
    await dialog.getByRole("textbox", { name: en ? "Source name" : "来源名称", exact: true }).fill(sourceName);
    await dialog.locator("#upstream-url").fill("https://example.invalid/inactive");
    const choose = async (label: string) => {
      await dialog.getByRole("button", { name: label, exact: true }).click();
    };
    const paste = en ? "Paste subscription content" : "粘贴订阅内容";
    await choose(paste);
    const content = dialog.getByRole("textbox", { name: en ? "Subscription content" : "订阅内容", exact: true });
    const save = dialog.getByRole("button", { name: en ? "Save source" : "保存来源", exact: true });
    await content.waitFor();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `source-paste-${lang}.png`),
        animations: "disabled",
      });
    await save.click();
    await dialog.getByRole("alert").waitFor();
    assert.equal(await content.getAttribute("aria-invalid"), "true");
    await content.fill("broken: [");
    await choose(en ? "Import subscription URL" : "导入订阅链接");
    await choose(paste);
    assert.equal(await content.inputValue(), "broken: [");
    await save.click();
    await dialog.getByText(en ? /Could not recognize the subscription/ : /无法识别订阅内容/).waitFor();
    assert.equal(await content.inputValue(), "broken: [");
    assert.equal(writes, 0);
    const uri = "ss://" + btoa("aes-128-gcm:synthetic-paste") + "@edge.example.invalid:443#Travel";
    await content.fill(Array(501).fill(uri).join("\n"));
    await save.click();
    await dialog.getByRole("alert").filter({ hasText: /500/ }).waitFor();
    assert.equal(writes, 0);
    if (en) {
      const manyHints = JSON.stringify({
        proxies: Array.from({ length: 100 }, (_, i) => ({
          name: "Proxy " + i, type: "http", server: "edge.example.invalid", port: 8000 + i,
        })),
        "proxy-groups": Array.from({ length: 16 }, (_, i) => ({
          name: "G".repeat(76) + i, type: "select", "include-all": true,
        })),
      });
      await content.fill(manyHints);
      await save.click();
      await dialog.getByRole("alert").filter({ hasText: /128 KiB/ }).waitFor();
      assert.equal(writes, 0);
    }
    const invalid = "anytls://synthetic@edge.example.invalid:443?idle-session-timeout=-1";
    const skip = dialog.getByRole("checkbox", { name: en ? /Skip these nodes/ : /跳过这些节点/ });
    await content.fill(invalid);
    await save.click();
    await dialog.getByRole("alert").filter({ hasText: /#1 · anytls · idle-session-timeout/ }).waitFor();
    assert.equal(await skip.count(), 0);
    // Imported names can share connection parameters. Keep all aliases when saving.
    const valid = en ? Array.from({ length: 51 }, (_, i) =>
      `trojan://synthetic-paste@edge${i % 49}.example.invalid:443?peer=tls.example.invalid&sni=tls.example.invalid&allowInsecure=1&udp=1#Travel${i}`,
    ) : [uri];
    const headers = ["REMARKS=synthetic-note", "STATUS=synthetic-status", "# synthetic-comment"];
    await content.fill(btoa([...headers, valid[0], invalid, ...valid.slice(1)].join("\r\n")));
    await save.click();
    await dialog.getByRole("alert").filter({ hasText: /#2 · anytls · idle-session-timeout/ }).waitFor();
    assert.equal(writes, 0);
    assert.equal(await skip.isChecked(), false);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `source-paste-review-${lang}.png`),
        mask: [content],
        maskColor: "#eee",
        animations: "disabled",
      });
    await skip.check();
    if (!en) {
      const pasted = [
        "ipv6: true",
        "port: 7890",
        "proxies:",
        "  - {name: Travel, type: anytls, server: edge.example.invalid, port: 443, password: synthetic-paste, client-fingerprint: chrome, idle-session-check-interval: 30, idle-session-timeout: 30, min-idle-session: 0, tfo: false}",
        "proxy-groups: [{name: Japan, type: select, proxies: [Travel]}]",
        "rules:",
        "  - DOMAIN-SUFFIX,local-only.example.invalid,DIRECT\n".repeat(12000),
      ].join("\n");
      assert.ok(pasted.length > 262144);
      const inserted = await content.evaluate((field: HTMLTextAreaElement, text: string) => {
        field.select();
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", text);
        field.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
        return field.value.length;
      }, pasted);
      assert.equal(inserted, pasted.length);
      await skip.waitFor({ state: "detached" });
    }
    const created = page.waitForResponse((res: any) =>
      res.url().endsWith("/api/v1/sources") && res.request().method() === "POST" && res.status() === 201);
    await save.click();
    const response = await created;
    const input = response.request().postDataJSON();
    assert.equal(writes, 1);
    assert.equal(input.kind, "imported_nodes");
    assert.equal(input.nodes.length, valid.length);
    assert.ok(response.request().postData().length < (en ? 16384 : 2048));
    assert.ok(!response.request().postData().includes("local-only.example.invalid"));
    for (const header of headers) assert.ok(!response.request().postData().includes(header));
    for (const field of ["url", "content", "upstream_headers", "refresh_interval_seconds", "input_format", "issues"])
      assert.equal(field in input, false);
    const source = await response.json();
    assert.equal(source.nodes.length, valid.length);
    if (!en) assert.deepEqual(source.nodes[0].upstream_groups, ["Japan"]);
    await dialog.waitFor({ state: "hidden" });
    await page.locator('[role="checkbox"][aria-checked="true"]').first().waitFor();
    assert.equal(await page.getByRole("checkbox", { name: new RegExp(sourceName) }).isChecked(), true);
    assert.equal(await draft.inputValue(), "Draft " + lang);
    await page.getByRole("button", { name: en ? "Create subscription" : "创建订阅", exact: true }).click();
    await page.waitForURL(/#\/subscriptions\/[a-f0-9-]+$/);
    const path = "/subscriptions/" + page.url().split("/subscriptions/")[1];
    const subscription = await (await f.request(path, "alice")).json();
    assert.equal(subscription.inputs[0].source_id, source.id);
    const link = await (await f.request(path + "/link", "alice")).json();
    const download = await f.dispatch(link.url, { method: "GET", headers: {} });
    assert.equal(download.status, 200);
    const config = await download.text();
    assert.ok(config.includes("synthetic-paste"));
    if (en) {
      assert.equal(config.match(/skip-cert-verify: true/g)?.length, valid.length);
      assert.equal(config.match(/udp: true/g)?.length, valid.length);
    } else {
      for (const option of ["client-fingerprint: chrome", "idle-session-check-interval: 30",
        "idle-session-timeout: 30", "min-idle-session: 0", "tfo: false"])
        assert.ok(config.includes(option), option);
    }
    await context.close();
  }
});

test("batch rename previews filtered nodes, validates patterns and saves only checked names", async (t) => {
  const origin = "http://127.0.0.1:18803";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const region = en ? "Hong Kong" : "香港";
    const names = [region + " 01", region + " 02", region + " 03", "Tokyo"];
    const created = await f.request("/sources", "alice", "POST", {
      name: en ? "Travel" : "旅行",
      kind: "imported_nodes",
      nodes: names.map((name, index) => ({
        name,
        protocol: "ss",
        cipher: "aes-128-gcm",
        password: "synthetic",
        server: "edge.example.invalid",
        port: 443 + index,
      })),
    });
    assert.equal(created.status, 201);
    const source = await created.json();
    const context = await spaContext(browser, f, origin, lang);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const writes: any[] = [];
    page.on("request", (req: any) => {
      if (req.method() === "PATCH" && req.url().endsWith("/nodes")) writes.push(req.postDataJSON());
    });
    const sub = await f.request("/subscriptions", "alice", "POST", {
      name: "Daily",
      target: "clash-meta",
      inputs: [
        {
          source_id: source.id,
          required: true,
          selector: { mode: "fixed", node_ids: [source.nodes[0].id] },
        },
      ],
    });
    assert.equal(sub.status, 201);
    const url = origin + "/#/sources/" + source.id + "?tab=nodes&node_protocol=ss";
    await page.goto(url + "&node_q=" + encodeURIComponent(region));
    const open = page.getByRole("button", { name: en ? "Batch rename" : "批量重命名", exact: true });
    await activateWithKeyboard(open);
    const dialog = page.getByRole("dialog");
    const text = (name: string) => dialog.getByRole("textbox", { name, exact: true });
    const save = dialog.getByRole("button", { name: en ? "Save changes" : "确认重命名" });
    assert.equal(await dialog.getByText("Tokyo").count(), 0);
    const find = text(en ? "Find" : "查找");
    const replacement = text(en ? "Replace with" : "替换为");
    await find.fill(region);
    await replacement.fill("$1");
    await dialog.getByText("$1 01", { exact: true }).waitFor();
    await activateWithKeyboard(
      dialog.getByRole("checkbox", { name: en ? "Use regular expression" : "使用正则表达式" }),
      "Space",
    );
    await find.fill("[");
    await dialog.getByText(en ? /Invalid regular/ : /正则表达式无效/).waitFor();
    assert.ok(await save.isDisabled());
    await replacement.fill("");
    await find.fill("^.*$");
    await dialog.getByText(en ? /Names must/ : /新名称不能为空/).waitFor();
    assert.ok(await save.isDisabled());
    await find.fill(region + " (\\d+)");
    await replacement.fill("HK-$1");
    await text(en ? "Prefix" : "前缀").fill("Asia · ");
    await text(en ? "Suffix" : "后缀").fill(" · A");
    await dialog.getByRole("checkbox", { name: new RegExp(region + " 02") }).click();
    await dialog.getByText("Asia · HK-03 · A", { exact: true }).waitFor();
    await dialog.getByText(en ? /Fixed selections/ : /固定选择会保留/).waitFor();
    await assertAuditSurface(page);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, "rename-" + lang + ".png"),
      });
    assert.equal(writes.length, 0);
    await activateWithKeyboard(save);
    await dialog.waitFor({ state: "hidden" });
    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0].renames, [
      { id: source.nodes[0].id, name: "Asia · HK-01 · A" },
      { id: source.nodes[2].id, name: "Asia · HK-03 · A" },
    ]);
    await page.getByText("Asia · HK-03 · A", { exact: true }).waitFor();
    assert.equal(page.url(), url);
    await page.reload();
    for (const name of ["Asia · HK-01 · A", names[1], "Asia · HK-03 · A", names[3]])
      await page.getByText(name, { exact: true }).waitFor();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, "renamed-" + lang + ".png"),
      });
    assert.equal(writes[0].rule.only.length, 2);
    const updates: any[] = [];
    page.on("request", (request: any) => {
      if (request.method() === "PUT" && request.url().endsWith("/nodes"))
        updates.push(request.postDataJSON());
    });
    const address = origin + "/#/sources/" + source.id;
    const update = page.getByRole("button", { name: en ? "Update nodes" : "更新节点", exact: true });
    const preview = dialog.getByRole("button", { name: en ? "Preview update" : "预览更新" });
    const confirm = dialog.getByRole("button", { name: en ? "Confirm update" : "确认更新" });
    const input = dialog.getByRole("textbox");
    const capture = async (key: string) => {
      await assertAuditSurface(page);
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, key + "-" + lang + ".png"),
          animations: "disabled",
        });
    };
    await page.goto(address);
    await page.reload();
    await update.waitFor();
    await page.getByRole("link", { name: "Daily", exact: true }).waitFor();
    await capture("overview");
    await activateWithKeyboard(update);
    await input.fill("invalid subscription");
    await preview.click();
    await dialog.getByRole("alert").first().waitFor();
    const next = [names[0], names[1], names[2], region + " 04"];
    const nodes = next.map((name, i) => ({
      type: "ss",
      name,
      server: "edge.example.invalid",
      port: i === 3 ? 470 : 443 + i,
      password: "synthetic",
      cipher: "aes-128-gcm",
    }));
    const yaml = [
      "#" + "a".repeat(270000),
      "proxies:",
      ...nodes.map((n) => "  - " + JSON.stringify(n)),
    ].join("\n");
    const encoded = Buffer.from(
      nodes
        .map(
          (n) =>
            "ss://" +
            btoa(n.cipher + ":" + n.password) +
            "@" +
            n.server +
            ":" +
            n.port +
            "#" +
            encodeURIComponent(n.name),
        )
        .join("\n"),
    ).toString("base64");
    const expected = ["Asia · HK-01 · A", names[1], "Asia · HK-03 · A", next[3]];
    for (const [index, paste] of [yaml, encoded].entries()) {
      if (index) {
        await page.reload();
        await update.click();
      }
      if (index) await input.fill(paste);
      else
        await input.evaluate((field: HTMLTextAreaElement, value: string) => {
          field.select();
          const clipboardData = new DataTransfer();
          clipboardData.setData("text/plain", value);
          field.dispatchEvent(
            new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
          );
        }, paste);
      await preview.click();
      await dialog.getByText(expected[0], { exact: true }).waitFor();
      assert.equal(await dialog.getByText(names[1], { exact: true }).count(), 2);
      assert.equal(await dialog.getByText(next[3], { exact: true }).count(), 2);
      assert.equal(updates.length, index);
      if (!index) {
        await capture("preview");
        const apply = dialog.getByRole("checkbox", { name: en ? /Apply saved/ : /按顺序应用/ });
        assert.ok(await apply.isChecked());
        await apply.click();
        const clear = dialog.getByRole("checkbox", {
          name: en ? /delete all saved rename rules/ : /同时删除所有已保存的规则/,
        });
        await clear.waitFor();
        assert.equal(await clear.isChecked(), false);
        assert.equal(await dialog.getByText(expected[0], { exact: true }).count(), 0);
        await apply.click();
        await dialog.getByText(expected[0], { exact: true }).waitFor();
      }
      await activateWithKeyboard(confirm);
      await dialog.waitFor({ state: "hidden" });
      await page.getByText(en ? /Update complete/ : /更新成功/).waitFor();
      assert.equal(updates.length, index + 1);
      const body = updates[index];
      assert.equal("content" in body, false);
      assert.ok(JSON.stringify(body).length < 4096);
      assert.deepEqual(
        body.nodes.map((node: any) => node.name),
        expected,
      );
      const current = await (await f.request("/sources/" + source.id, "alice")).json();
      assert.deepEqual(
        current.nodes.map((node: any) => node.name),
        expected,
      );
      assert.equal(current.nodes[0].id, source.nodes[0].id);
      assert.notEqual(current.nodes[3].id, source.nodes[3].id);
    }
    // A one-off update without applying rules must not erase them.
    await update.click();
    await input.fill(encoded);
    await preview.click();
    await dialog.getByText(expected[0], { exact: true }).waitFor();
    await dialog.getByRole("checkbox", { name: en ? /Apply saved/ : /按顺序应用/ }).click();
    await confirm.click();
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(
      updates[2].nodes.map((node: any) => node.name),
      next,
    );
    assert.equal(updates[2].clear_rename_rules, undefined);
    await page.reload();
    await update.click();
    await input.fill(encoded);
    await preview.click();
    await dialog.getByText(expected[0], { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(updates.length, 3);
    await context.close();
  }
});

test("region and tag filters keep a saved rename scoped to the selected occurrence after a paste", async (t) => {
  const origin = "http://127.0.0.1:18803";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const nodes = ["Edge", "Edge", "Other"].map((name, index) => ({
    name,
    protocol: "ss",
    cipher: "aes-128-gcm",
    server: "edge.example.invalid",
    port: 443 + index,
    password: "synthetic",
  }));
  const created = await f.request("/sources", "alice", "POST", {
    kind: "manual",
    name: "Travel",
    nodes,
  });
  assert.equal(created.status, 201);
  const source = await created.json();
  const path = "/sources/" + source.id;
  for (const [index, row] of source.nodes.entries()) {
    const meta = await f.request(
      path + "/nodes/" + row.id + "/metadata",
      "alice",
      "PUT",
      { region: index === 2 ? "JP" : "HK", tags: [index ? "fast" : "other"] },
      { "If-Match": '"' + (index + 1) + '"', "Idempotency-Key": crypto.randomUUID() },
    );
    assert.equal(meta.status, 200);
  }
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await spaContext(browser, f, origin, "zh-CN");
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(origin + "/#" + path + "?tab=nodes");
  for (const [label, value] of [
    ["地区标注", "HK"],
    ["标签", "fast"],
  ]) {
    const filter = page.getByRole("combobox", { name: label, exact: true });
    await filter.click();
    await page.getByRole("option", { name: value, exact: true }).click();
    await filter.getByText(value, { exact: true }).waitFor();
  }
  assert.equal(await page.locator("tbody tr").count(), 1);
  await page.getByRole("button", { name: "批量重命名", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "前缀" }).fill("Fast ");
  await dialog.getByText("Fast Edge", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "确认重命名" }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByText("Fast Edge", { exact: true }).waitFor();
  const rules = await (await f.request(path + "/rename-rules", "alice")).json();
  assert.deepEqual(rules.rules[0].only, [{ name: "Edge", protocol: "ss", occurrence: 1 }]);
  await page.reload();
  await page.getByRole("button", { name: "更新节点", exact: true }).click();
  await dialog
    .getByRole("textbox")
    .fill(
      nodes
        .map(
          (n) =>
            "ss://" + btoa(n.cipher + ":" + n.password) + "@" + n.server + ":" + n.port + "#" + n.name,
        )
        .join("\n"),
    );
  await dialog.getByRole("button", { name: "预览更新" }).click();
  await dialog.getByText("Fast Edge", { exact: true }).waitFor();
  assert.deepEqual(await dialog.locator("tbody tr td:last-child").allTextContents(), [
    "Edge",
    "Fast Edge",
    "Other",
  ]);
  await dialog.getByRole("button", { name: "确认更新" }).click();
  await dialog.waitFor({ state: "hidden" });
  const saved = await (await f.request(path, "alice")).json();
  assert.deepEqual(
    saved.nodes.map((n: any) => n.name),
    ["Edge", "Fast Edge", "Other"],
  );
  assert.deepEqual(
    saved.nodes.map((n: any) => n.id),
    source.nodes.map((n: any) => n.id),
  );
  await context.close();
});
