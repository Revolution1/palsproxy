import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("plan fitting and editing use the current subscription draft", async (t) => {
  const origin = "http://127.0.0.1:18898";
  const f = await circleFixture(t, { runtime: true, origin });
  const sources: { id: string; nodes: { id: string }[] }[] = [];
  for (const name of ["US-main", "US-cloud", "Company"]) {
    const r = await f.request("/sources", "alice", "POST", {
      name,
      kind: "manual",
      nodes: Array.from({ length: name === "Company" ? 4 : 1 }, (_, i) => ({
        name: name + i,
        protocol: "ss",
        server: "example.invalid",
        port: 443 + i,
        cipher: "aes-128-gcm",
        password: "synthetic-" + name,
      })),
    });
    sources.push(await r.json());
  }
  const groups = [
    {
      id: "daily",
      type: "select",
      name: "Daily",
      members: [{ kind: "nodes", source_alias: "main" }],
    },
    {
      id: "office",
      type: "url-test",
      name: "Office",
      members: [{ kind: "nodes", source_alias: "office" }],
    },
  ];
  const rules = [
    {
      type: "DOMAIN",
      value: "update.example.com",
      policy: { kind: "group", id: "daily" },
    },
    ...Array.from({ length: 151 }, (_, i) => ({
      type: "DOMAIN-SUFFIX",
      value: i + ".example.com",
      policy: { kind: "group", id: "office" },
    })),
    { type: "GEOIP", value: "CN", policy: { kind: "builtin", name: "DIRECT" } },
    { type: "MATCH", policy: { kind: "group", id: "daily" } },
  ];
  const recipe = await (
    await f.request("/recipes", "alice", "POST", {
      name: "Office plan",
      bundle: {
        sdk_version: "1",
        target: "clash-meta",
        payload: {
          kind: "template",
          format: "json",
          source: JSON.stringify({ schema_version: 1, groups, rules }),
        },
      },
    })
  ).json();
  const body = {
    name: "Office copy",
    target: "clash-meta",
    inputs: sources.map((s, i) => ({
      source_id: s.id,
      source_alias: ["main", "cloud", "office"][i],
      required: true,
      selector: { mode: "all" },
    })),
    template: { recipe_id: recipe.id, version: 1 },
  };
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", body)
  ).json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  await t.test(
    "add a source to Daily and recover a failed source read without changing rules",
    async () => {
      const original = {
        ...body,
        name: "Group recovery",
        inputs: [body.inputs[0], body.inputs[2]],
      };
      const saved = await (
        await f.request("/subscriptions", "alice", "POST", original)
      ).json();
      const context = await spaContext(browser, f, origin, "zh-CN");
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      const path = "/subscriptions/" + saved.id;
      const broken = "**/api/v1/sources/" + sources[1].id;
      let attempts = 0;
      let originalReads = 0;
      page.on("request", (request: import("playwright").Request) => {
        if (original.inputs.some(i => request.url() === origin + "/api/v1/sources/" + i.source_id))
          originalReads++;
      });
      await page.route(broken, (route: import("playwright").Route) => {
        attempts++;
        return route.fulfill({ status: 503, json: {} });
      });
      await page.goto(origin + "/#" + path);
      await page.getByText(/5 个候选节点 ·/).waitFor();
      const manage = page.getByRole("button", { name: "管理来源", exact: true });
      const drawer = page.getByRole("dialog", { name: "管理来源" });
      const done = drawer.getByRole("button", { name: "完成", exact: true });
      const cloud = drawer.getByRole("checkbox", { name: /US-cloud/ });
      await manage.click();
      await cloud.check();
      await done.click();
      const retry = page.getByRole("button", { name: "重试加载失败的项目" });
      await retry.waitFor();
      assert.equal(originalReads, original.inputs.length);
      assert.equal(attempts, 2);
      assert.equal(
        await page
          .getByText(/以下出口或规则缺少候选节点|0 个候选节点/)
          .count(),
        0,
      );
      await page.unroute(broken);
      await retry.click();
      await retry.waitFor({ state: "hidden" });
      await page.getByRole("button", { name: /为新增来源分组/ }).click();
      const group = page.getByRole("group", {
        name: "将「US-cloud」加入策略组",
      });
      const daily = group.getByRole("checkbox", { name: "Daily" });
      await daily.check();
      await page.getByText(/6 个候选节点 ·/).waitFor();
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await group.screenshot({
          path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, "add-source.png"),
        });
      await daily.uncheck();
      assert.equal(await daily.isChecked(),false);
      await page.getByText(/6 个候选节点 ·/).waitFor();
      await daily.check();
      await manage.click();
      await cloud.uncheck();
      await done.click();
      await page.getByText(/5 个候选节点 ·/).waitFor();
      await page.getByRole("button",{name:"从来源库添加"}).click();
      await page.getByRole("dialog").getByRole("button",{name:/US-cloud/}).click();
      await page.getByRole("dialog").getByRole("button",{name:"应用到草稿"}).click();
      await page.getByText(/6 个候选节点 ·/).waitFor();
      assert.equal(await daily.isChecked(),true);
      await page.getByRole("button",{name:"撤销上次分流修改"}).click();
      await page.getByText(/5 个候选节点 ·/).waitFor();
      assert.equal(await daily.count(),0);
      await manage.click();
      await cloud.check();
      await done.click();
      assert.equal(await daily.isChecked(), false);
      await daily.check();
      const save = page.waitForResponse(
        (response: import("playwright").Response) =>
          response.request().method() === "PUT" && response.url() === origin + "/api/v1" + path,
      );
      await page
        .getByRole("button", { name: "保存并更新", exact: true })
        .click();
      assert.equal((await save).status(), 200);
      const updated = await (await f.request(path, "alice")).json();
      assert.deepEqual(updated.template, original.template);
      assert.equal(updated.inputs.length, 3);
      assert.deepEqual(updated.routing.custom.groups[0].members, [
        ...groups[0].members,
        { kind: "nodes", source_id: sources[1].id },
      ]);
      assert.deepEqual(updated.routing.custom.groups[1], groups[1]);
      assert.equal(updated.routing.custom.rules, undefined);
      await page.reload();
      await page.getByText(/6 个候选节点 ·/).waitFor();
      const action=(name:string)=>page.getByRole("button",{name,exact:true});
      await action("订阅 YAML").click();
      const yaml=page.getByRole("textbox",{name:"订阅 YAML"});
      const document=await yaml.inputValue();
      assert.ok(document.includes(sources[1].id));
      await yaml.fill(document.replace("type: select","type: invalid"));
      await page.getByText(/请检查组 ID/).waitFor();
      assert.equal(await action("应用到草稿").isDisabled(),true);
      await yaml.fill(document.replace("type: select","type: fallback"));
      await action("应用到草稿").click();
      await page.getByRole("region",{name:"Daily"}).getByRole("combobox",{name:"选择方式"}).filter({hasText:"故障转移"}).waitFor();
      await action("撤销上次分流修改").click();
      assert.equal(await action("保存并更新").count(),0);
      await context.close();
    },
  );
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang);
    const page = await context.newPage();
    page.setDefaultTimeout(9000);
    const errors: string[] = [];
    page.on("pageerror", (e: Error) => errors.push(e.message));
    const shot = async (name: string) => {
      if (process.env.PALSPROXY_SCREENSHOT_DIR) {
        const failure = name.startsWith("failure");
        const panel = page.locator("fieldset.panel").first();
        const target = [
          "reuse",
          "saved",
          "parts",
          "yaml",
          "yaml-mobile",
        ].includes(name)
          ? page.getByRole("dialog")
          : name === "tools"
            ? page.locator("#subscription-advanced")
            : name === "history"
              ? page.locator("#subscription-history")
              : name === "mobile-edit"
                ? page.getByRole("complementary", { name: "Groups" })
                : name === "rules"
                  ? panel.getByRole("table").last().locator("../..")
                  : name === "catalog"
                    ? page.getByRole("tabpanel").first()
                    : name === "preview"
                      ? panel.locator('[data-slot="draft-review"]')
                      : panel.locator('[data-slot="composition"]');
        if (!failure && !en)
          await target.evaluate((element: HTMLElement) =>
            element.scrollIntoView({ block: "center" }),
          );
        await (failure ? page : target).screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            "composer-" + name + ".png",
          ),
          animations: "disabled",
          ...(failure ? { fullPage: true } : {}),
        });
      }
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
    };
    const button = (name: string | RegExp) =>
      page.getByRole("button", { name, exact: typeof name === "string" });
    const select = async (name: string, option: string | RegExp) => {
      await page.getByRole("combobox", { name, exact: true }).click();
      await page
        .getByRole("option", {
          name: option,
          exact: typeof option === "string",
        })
        .click();
    };
    try {
      if (en) {
        await page.goto(origin + "/#/recipes?catalog=builtin");
        await button("Use template · Simple routing").click();
        await page
          .getByRole("dialog")
          .getByRole("button", { name: "Create subscription", exact: true })
          .click();
        await page.getByRole("checkbox", { name: /US-main/ }).check();
        await page.getByRole("checkbox", { name: /Company/ }).check();
        await button("Use template").click();
        await button(/Simple routing/).click();
        await page.getByText(/5 candidates ·/).waitFor();
        await button("Restore smart routing").click();
        await button("Replace draft settings").click();
        await button("Change template").click();
        await button(/Office plan/).click();
        await button("Pin this version").click();
        await select("Source for Daily · main", "US-main");
        await select("Source for Office · office", "Company");
        await page.getByText(/5 candidates ·/).waitFor();
        await shot("mobile");
        const openDaily=()=>page.locator('[data-slot="composition"]').getByRole("button",{name:/Daily/}).click();
        await openDaily();
        const groupPanel = page.getByRole("complementary", { name: "Groups" });
        const daily = groupPanel
          .getByRole("textbox", { name: "Group name" })
          .first();
        await daily.fill("Daily backup");
        await shot("mobile-edit");
        await button("Done").click();
        const ids = page.getByRole("checkbox", {
          name: "Append an ID to exported node names",
        });
        await ids.check();
        await button("Undo last routing change").click();
        assert.equal(await ids.isChecked(), true);
        await openDaily();
        assert.equal(await daily.inputValue(), "Daily");
        await button("Done").click();
        await button("Add rules").click();
        await page
          .getByRole("textbox", { name: "Match value" })
          .fill("host.0.example.com\nsecond.example.com");
        await button("Done").click();
        await page
          .getByRole("textbox", { name: /Enter a domain/ })
          .fill("host.0.example.com");
        await page.getByText(/#1 · DOMAIN → Daily/).waitFor();
        await shot("rules");
        await button("Reset to base plan").click();
        await page
          .getByRole("dialog")
          .getByRole("button", { name: "Cancel", exact: true })
          .click();
        await page.getByText(/#1 · DOMAIN → Daily/).waitFor();
        await button("Edit YAML").click();
        const yaml = page.getByRole("textbox", {
          name: "Routing rules · YAML",
        });
        const original = await yaml.inputValue();
        assert.match(original, /DOMAIN,host.0.example.com,Daily/);
        await yaml.fill(
          original.replace("MATCH,Daily", "MATCH,Office") +
            " # mobile fallback",
        );
        const colored = page.getByRole("dialog").locator("pre code");
        await colored
          .locator(".hljs-comment")
          .filter({ hasText: "mobile fallback" })
          .waitFor();
        assert.equal(await colored.textContent(), await yaml.inputValue());
        await yaml.evaluate((field: HTMLTextAreaElement) => {
          field.scrollTop = field.scrollHeight;
          field.scrollLeft = field.scrollWidth;
        });
        await page.waitForFunction(() => {
          const field = document.querySelector('[role="dialog"] textarea')!;
          const layer = document.querySelector(
            '[role="dialog"] pre code',
          )!.parentElement!;
          const matrix = new DOMMatrix(getComputedStyle(layer).transform);
          return (
            field.scrollLeft > 0 &&
            matrix.m41 === -field.scrollLeft &&
            matrix.m42 === -field.scrollTop
          );
        });
        await yaml.evaluate((field: HTMLTextAreaElement) => {
          field.scrollLeft = 0;
        });
        await shot("yaml-mobile");
        await button("Apply to draft").click();
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        await button("Create subscription").click();
        await page.waitForURL(/#\/subscriptions\/[a-f0-9-]+$/);
        const saved = await (
          await f.request(
            "/subscriptions/" + page.url().split("/").at(-1),
            "alice",
          )
        ).json();
        assert.equal(saved.routing.append_node_id, true);
        assert.equal(saved.routing.custom.rules.length, 156);
        assert.deepEqual(saved.routing.custom.rules.at(-1), {
          type: "MATCH",
          policy: { kind: "group", id: "office" },
          comment: "mobile fallback",
        });
        await page.reload();
        await button("Edit YAML").click();
        assert.match(
          await yaml.inputValue(),
          /# mobile fallback\s+- 'MATCH,Office'/,
        );
        await page
          .getByRole("dialog")
          .getByRole("button", { name: "Cancel", exact: true })
          .click();
        await button("Developer options").click();
        await button("History and troubleshooting").click();
        await page
          .getByText("Current configuration", { exact: true })
          .waitFor();
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          ),
          false,
        );
      } else {
        await page.goto(origin + "/#/subscriptions/" + sub.id);
        await page.getByText(/6 个候选节点 ·/).waitFor();
        await button("节点与分组").click();
        await shot("nodes");
        const address = page.url();
        const groupPanel = page.getByRole("complementary", { name: "策略组" });
        const pick = (name: string) =>
          page.getByRole("checkbox", {
            name: "选为组成员 · " + name,
            exact: true,
          });
        // The rules table remains visible even if the inventory collapses.
        const inventory = page.locator('[data-slot="composition"]');
        const nodeTable = inventory.getByRole("table");
        const search = inventory.getByRole("textbox", {
          name: "搜索节点或来源名称",
        });
        await button("新建策略组").click();
        await groupPanel.getByRole("region", { name: "新组" }).waitFor();
        await search.waitFor();
        const cloudRow = nodeTable.getByRole("row").filter({ hasText: "US-cloud0" });
        await cloudRow.waitFor();
        await button("撤销上次分流修改").click();
        assert.equal(await pick("US-cloud0").count(), 0);
        await button("将 US-cloud0 加入组").click();
        await page.getByRole("menuitem", { name: "Daily" }).click();
        await groupPanel
          .getByRole("listitem")
          .filter({ hasText: "US-cloud0" })
          .waitFor();
        await cloudRow
          .getByRole("button", { name: "编辑组 · Daily", exact: true })
          .waitFor();
        await button("撤销上次分流修改").click();
        assert.equal(await button("保存并更新").count(), 0);
        assert.equal(await button("放弃修改").count(), 0);
        assert.equal(
          await groupPanel
            .getByRole("listitem")
            .filter({ hasText: "US-cloud0" })
            .count(),
          0,
        );
        assert.equal(page.url(), address);
        const dailyCard = groupPanel.getByRole("region", { name: "Daily" });
        await page
          .getByRole("row")
          .filter({ hasText: "US-cloud0" })
          .locator("[draggable=true]")
          .dragTo(dailyCard);
        await dailyCard
          .getByRole("listitem")
          .filter({ hasText: "US-cloud0" })
          .waitFor();
        await button("撤销上次分流修改").click();
        await button("更换模板").click();
        await button(/Office plan/).click();
        const fit = page.waitForResponse((r: any) =>
          r.url().endsWith("/subscriptions/preview"),
        );
        await page
          .getByRole("dialog")
          .getByRole("button", { name: "预览分流结果" })
          .click();
        assert.equal((await (await fit).json()).nodes.length, 5);
        await page.keyboard.press("Escape");
        await button("批量分组").click();
        for (const name of ["US-main0", "US-cloud0"]) await pick(name).check();
        await button("用所选节点建组").click();
        const names = groupPanel.getByRole("textbox", { name: "组名" });
        await names.last().fill("美国主备");
        await groupPanel
          .getByRole("combobox", { name: "选择方式" })
          .last()
          .click();
        await page.getByRole("option", { name: "故障转移" }).click();
        const backup = groupPanel.getByRole("region", { name: "美国主备" });
        await backup.getByRole("button", { name: "下移" }).first().click();
        await backup.getByRole("button", { name: "上移" }).last().click();
        assert.equal(await page.getByRole("dialog").count(), 0);
        assert.ok(await nodeTable.isVisible());
        await shot("fallback");
        await page.getByText(/还没有流量指向「美国主备」/).waitFor();
        await select("将「Daily」改为使用其他组", "美国主备");
        await page.getByText(/6 个候选节点 ·/).waitFor();
        await page.getByText(/被 2 条规则和 1 个组引用/).waitFor();
        await shot("groups");
        await page
          .getByRole("textbox", { name: /输入域名/ })
          .fill("update.example.com");
        await select("第 1 条规则的出口", "Office");
        await page.getByText(/#1 · DOMAIN → Office/).waitFor();
        await button("撤销上次分流修改").click();
        await page
          .getByRole("table")
          .last()
          .getByRole("button", { name: "编辑组 · Daily" })
          .first()
          .click();
        await names.first().fill("日常出口");
        await page.getByText(/#1 · DOMAIN → 日常出口/).waitFor();
        assert.equal(page.url(), address);
        await names.first().fill("Daily");
        await page.getByText(/#1 · DOMAIN → Daily/).waitFor();
        await button("另存为模板").click();
        await page
          .getByRole("textbox", { name: "模板名称" })
          .fill("Portable routing");
        const upload = page.waitForResponse(
          (r: any) =>
            r.request().method() === "POST" && r.url().endsWith("/recipes"),
        );
        await button("保存到我的模板").click();
        const response = await upload;
        assert.equal(response.status(), 201);
        const asset = await response.json();
        const version = await (
          await f.request("/recipes/" + asset.id + "/versions/1", "alice")
        ).json();
        assert.equal(version.bundle.payload.format, "yaml");
        for (const source of sources)
          assert.ok(!version.bundle.payload.source.includes(source.id));
        assert.ok(version.bundle.payload.source.includes("pick_node_"));
        await button("继续编辑订阅").click();
        await button("检查变更").click();
        const run = page.waitForResponse((r: any) =>
          r.url().endsWith("/versions/1/preview"),
        );
        await button("预览分流结果").click();
        const output = await (await run).json();
        assert.equal(output.nodes.length, 6);
        assert.deepEqual(output.rules, rules);
        assert.equal(output.groups[2].type, "fallback");
        assert.deepEqual(
          output.groups[2].members.map((m: any) => m.ref),
          sources.slice(0, 2).map((s) => s.id + ":" + s.nodes[0].id),
        );
        await page.getByText("查看脱敏配置").click();
        await page
          .locator("pre code")
          .filter({ hasText: "fallback" })
          .waitFor();
        await page.getByText("查看脱敏配置").click();
        await button("查看实际去向 · 1 · Daily").click();
        await page.getByText(/Daily → 美国主备 → 1. US-main0/).waitFor();
        await shot("preview");
        const save = page.waitForResponse(
          (r: any) =>
            r.request().method() === "PUT" && r.url().endsWith(sub.id),
        );
        await button("保存并更新").click();
        assert.equal((await save).status(), 200);
        await page.reload();
        await page.getByText(/6 个候选节点 ·/).waitFor();
        const stored = await (
          await f.request("/subscriptions/" + sub.id, "alice")
        ).json();
        assert.equal(stored.routing.custom.rules, undefined);
        assert.equal(stored.routing.custom.groups[2].type, "fallback");
        assert.deepEqual(
          stored.routing.custom.groups[2].members.map((m: any) => m.ref),
          output.groups[2].members.map((m: any) => m.ref),
        );
        await button("编辑 YAML").click();
        const yaml = page.getByRole("textbox", { name: "分流规则 · YAML" });
        const source = await yaml.inputValue();
        assert.equal(source.split("\n").length, 155);
        await yaml.fill(source.replace("MATCH,Daily", "MATCH,unknown"));
        await button("第 155 行").click();
        assert.equal(await button("应用到草稿").isDisabled(), true);
        assert.match(
          await yaml.evaluate((el: HTMLTextAreaElement) =>
            el.value.substring(el.selectionStart, el.selectionEnd),
          ),
          /MATCH,unknown/,
        );
        await page
          .getByRole("dialog")
          .getByRole("button", { name: "取消", exact: true })
          .click();
        await button("继续编辑").click();
        assert.match(await yaml.inputValue(), /MATCH,unknown/);
        await yaml.fill(
          source.replace(
            "rules:",
            "rules:\n  # 优先走美国主备\n  - 'DOMAIN,one.example.com,美国主备'",
          ),
        );
        await page.getByText(/校验通过 · 155/).waitFor();
        const colored = page.getByRole("dialog").locator("pre code");
        await colored
          .locator(".hljs-name")
          .filter({ hasText: "美国主备" })
          .waitFor();
        assert.equal(await colored.textContent(), await yaml.inputValue());
        const colors = await colored.evaluate((code: HTMLElement) =>
          ["title", "string", "name", "comment"].map(
            (part) =>
              getComputedStyle(code.querySelector(".hljs-" + part)!).color,
          ),
        );
        assert.equal(new Set(colors).size, 4);
        await yaml.evaluate((el: HTMLTextAreaElement) => {
          el.scrollTop = 0;
        });
        await shot("yaml");
        await button("应用到草稿").click();
        await page.getByText("# 优先走美国主备", { exact: true }).waitFor();
        await button("开发者选项").click();
        const tools = page.locator("#subscription-advanced");
        await tools.getByText("未保存修改", { exact: true }).first().waitFor();
        await shot("tools");
        await tools.getByRole("button", { name: "预览分流结果" }).click();
        await tools
          .getByText(/155 条规则/)
          .first()
          .waitFor();
        await button("开发者选项").click();
        await button("更新记录与故障排查").click();
        await page.getByText("当前配置", { exact: true }).waitFor();
        await shot("history");
        await page.getByRole("tab", { name: "来源同步" }).click();
        await page.getByText(/暂无可见同步记录/).waitFor();
        await button("更新记录与故障排查").click();
        await button("撤销上次分流修改").click();
        assert.equal(await button("保存并更新").count(), 0);
        await button("节点与分组").click();
        await backup.getByRole("button", { name: "下移" }).first().click();
        await button("检查变更").click();
        await page
          .getByText(/154 条规则的条件、出口引用和顺序保持不变/)
          .waitFor();
        assert.equal(await page.getByText(/从 6 个变为 6 个/).count(), 0);
        await button("撤销上次分流修改").click();
        assert.equal(await button("保存并更新").count(), 0);
        await page.goto(origin + "/#/recipes?catalog=builtin");
        await button("使用模板 · 主备线路").waitFor();
        await shot("catalog");
        await button("使用模板 · 主备线路").click();
        await button("选择 Office copy").click();
        await select("选择主节点", /US-main0/);
        await select("选择备用节点", /US-cloud0/);
        await select("主备线路的使用方式", /将「Daily」改成主备/);
        await shot("reuse");
        await button("应用主备到草稿").click();
        await groupPanel
          .getByRole("region", { name: "Daily" })
          .getByRole("listitem")
          .filter({ hasText: "US-cloud0" })
          .waitFor();
        await page
          .getByText(/3 个组 · 154 条规则/)
          .first()
          .waitFor();
        await button("撤销上次分流修改").click();
        await page.getByText(/6 个候选节点 ·/).waitFor();
        await page.goto(origin + "/#/recipes");
        await button("使用模板 · Portable routing").click();
        await button("选择 Office copy").click();
        await page.getByText(/6 个候选节点 ·/).waitFor();
        await button("只复用一部分").click();
        await page.getByRole("checkbox", { name: /Daily · 手动选择/ }).check();
        await page.getByText(/同时复制引用的子组/).waitFor();
        await select("只复用一部分", "只复用分流规则");
        await select("复用范围", /仅 Office/);
        await select("Office 对应的本地组", "Daily");
        await shot("parts");
        await button("插入匹配规则").click();
        await page
          .getByText(/305 条规则/)
          .first()
          .waitFor();
        await button("撤销上次分流修改").click();
        await button("更换模板").click();
        await button(/Portable routing/).click();
        await button("绑定此版本").click();
        await page
          .getByRole("dialog")
          .getByRole("button", { name: /替换/ })
          .click();
        await select("美国主备 · 固定节点 1", /US-main0/);
        await select("美国主备 · 固定节点 2", /US-cloud0/);
        await page.getByText(/6 个候选节点 ·/).waitFor();
        const original = await (
          await f.request("/subscriptions/" + sub.id, "alice")
        ).json();
        assert.equal(original.template.recipe_id, recipe.id);
        assert.equal(original.revision, stored.revision);
      }
      assert.deepEqual(errors, []);
    } catch (e) {
      console.log("page errors", errors);
      await shot("failure-" + lang).catch(() => {});
      throw e;
    }
    await context.close();
  }
});
