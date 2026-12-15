import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import { MachineRepository } from "../../src/repositories/machines.ts";
import { NodeConfigService } from "../../src/services/node-configs.ts";
import { digest } from "../../src/services/setup.ts";
import type { Principal } from "../../src/services/principal.ts";

test("managed source nodes link their owner to the existing server node management page", async (t) => {
  const origin = "http://127.0.0.1:18794",
    f = await circleFixture(t, { runtime: true, origin }),
    browser = await launchBrowser();
  t.after(() => browser.close());
  const p: Principal = {
      id: f.ids.alice,
      role: "member",
      kind: "session",
      hash: await digest(f.cookies.alice.split("=")[1]),
      created_at: 100,
    },
    machine = crypto.randomUUID();
  await new MachineRepository(f.env.DB).create(p, machine, {
    name: "Managed source server",
  });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine)
    .run();
  const configs = new NodeConfigService(f.env, p);
  const node = await configs.create(machine, 1, {
    name: "Managed node",
    settings: {
      protocol: "trojan",
      listen: "127.0.0.1",
      port: 8443,
      server: "example.invalid",
      server_port: 443,
      server_name: "example.invalid",
      certificate_ref: "main",
    },
    member_ids: [p.id],
  });
  const context = await spaContext(browser, f, origin, "en"),
    page = await context.newPage();
  await page.goto(origin + "/#/sources/" + machine);
  await page.getByRole("tab", {name: "Overview", exact: true}).waitFor();
  assert.equal(await page.getByText(/^Source account allowance:/).count(), 0);
  await page.getByRole("tab", {name: "Nodes", exact: true}).click();
  const manage = page.getByRole("link", {
    name: "Manage on server",
    exact: true,
  });
  await manage.waitFor();
  assert.equal(
    await manage.getAttribute("href"),
    "#/machines/" + machine + "?tab=nodes",
  );
  await page.getByRole("tab", { name: "Update history", exact: true }).click();
  await page
    .getByText("Published node configuration", { exact: true })
    .waitFor();
  await page.getByRole("tab", { name: "Nodes", exact: true }).click();
  await manage.click();
  await page
    .getByRole("heading", { name: "Managed source server", exact: true })
    .waitFor();
  assert.ok(page.url().includes("/machines/" + machine + "?tab=nodes"));
  await configs.archive(machine, node.node_id, 2, { node_revision: 1 });
  const history = await (
    await f.request("/sources/" + machine + "/history", "alice")
  ).json();
  assert.ok(
    history.items.some(
      (event: { action: string }) => event.action === "node.archived",
    ),
  );
  assert.ok(
    history.items.some(
      (event: { action: string }) =>
        event.action === "node.configuration_published",
    ),
  );
  await context.close();
});

test("source detail tabs and manual node editing preserve secrets, show reference impact and work in Chinese desktop / English mobile", async (t) => {
  const origin = "http://127.0.0.1:18793",
    f = await circleFixture(t, { runtime: true, origin, ipMode: "local" }),
    browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      secret = "synthetic-hidden-node-" + lang;
    const node = {
      name: "Original " + lang,
      protocol: "ss",
      server: "edge.example.invalid",
      port: 443,
      password: secret,
      cipher: "aes-128-gcm",
      udp: true,
    };
    const response = await f.request("/sources", "alice", "POST", {
      name: "Node maintenance " + lang,
      kind: "manual",
      nodes: [
        node,
        { ...node, name: "Other node", server: "other.example.invalid" },
      ],
      sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
    });
    assert.equal(response.status, 201);
    const source = await response.json(),
      id = source.nodes[0].id;
    const current = async () =>
      (await f.request("/sources/" + source.id, "alice")).json();
    for (const who of ["alice", "bob"]) {
      const sub = await f.request("/subscriptions", who, "POST", {
        name:
          who === "alice"
            ? "My all-node subscription"
            : "Hidden Bob subscription",
        target: "clash-meta",
        inputs: [
          {
            source_id: source.id,
            required: true,
            selector:
              who === "alice"
                ? { mode: "all" }
                : { mode: "fixed", node_ids: [id] },
          },
        ],
      });
      assert.equal(sub.status, 201);
    }
    const context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors: string[] = [],
      writes: string[] = [];
    page.on("pageerror", (error: Error) => errors.push(error.message));
    page.on("request", (r: any) => {
      if (
        ["POST", "PUT", "DELETE"].includes(r.method()) &&
        r.url().includes("/nodes")
      )
        writes.push(r.method());
    });
    await page.goto(origin + "/#/sources/" + source.id);
    await page
      .getByRole("tab", { name: en ? "Overview" : "概览", exact: true })
      .waitFor();
    assert.equal(await page.getByRole("tab").count(), 5);
    await page.getByRole("button", { name: en ? "More actions" : "更多操作", exact: true }).click();
    await page.getByRole("menuitem", { name: en ? "Edit name and purposes" : "编辑名称和用途" }).click();
    await page.getByRole("button", { name: en ? "Add purpose rule" : "添加用途规则" }).click();
    await page.getByLabel(en ? "Purpose name" : "用途名称", { exact: true }).fill("Altlayer Infra");
    await page.getByLabel(en ? "Destination" : "分流目标", { exact: true }).fill(".corp.example");
    await page.getByRole("button", { name: en ? "Add purpose rule" : "添加用途规则" }).click();
    await page.getByLabel(en ? "Purpose name" : "用途名称", { exact: true }).nth(1).fill("Lab");
    await page.getByLabel(en ? "Destination" : "分流目标", { exact: true }).nth(1).fill("10.8.0.0/16");
    await page.getByRole("button", { name: en ? "Save" : "保存", exact: true }).click();
    await page.getByText("10.8.0.0/16", { exact: true }).waitFor();
    await page.getByText(".corp.example", { exact: true }).waitFor();
    await page.reload();
    await page.getByText("Altlayer Infra", { exact: true }).waitFor();
    assert.equal(await page.getByText(en ? "All nodes in this source" : "本来源全部节点", { exact: true }).count(), 2);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({ path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, "source-purpose-" + lang + ".png") });

    assert.equal(await page.getByText(en ? /^Source account allowance:/ : /^来源账户额度/).count(), 0);
    await page
      .getByRole("tab", { name: en ? "Nodes" : "节点", exact: true })
      .click();
    await page
      .getByRole("textbox", {
        name: en ? "Search node names" : "搜索节点名称",
        exact: true,
      })
      .fill("Original");
    await page.reload();
    assert.equal(
      await page
        .getByRole("textbox", {
          name: en ? "Search node names" : "搜索节点名称",
          exact: true,
        })
        .inputValue(),
      "Original",
    );
    assert.ok(page.url().includes("tab=nodes"));
    await page
      .getByRole("textbox", {
        name: en ? "Search node names" : "搜索节点名称",
        exact: true,
      })
      .fill("");
    await page
      .getByRole("button", {
        name: (en ? "Edit node " : "编辑节点 ") + node.name,
        exact: true,
      })
      .click();
    let editor = page.getByRole("dialog");
    await editor
      .getByLabel(en ? "Node name" : "节点名称", { exact: true })
      .waitFor();
    assert.equal(
      await editor
        .getByLabel(en ? "Node password" : "节点密码", { exact: true })
        .inputValue(),
      "",
    );
    assert.ok(!(await page.content()).includes(secret));
    await editor
      .getByLabel(en ? "Node name" : "节点名称", { exact: true })
      .fill("Renamed " + lang);
    await editor
      .getByRole("button", {
        name: en ? "Review node changes" : "检查节点变更",
        exact: true,
      })
      .click();
    let review = page.getByRole("alertdialog");
    await review
      .getByText("My all-node subscription", { exact: true })
      .waitFor();
    assert.ok(!(await review.innerText()).includes("Hidden Bob"));
    assert.ok(
      (await review.evaluate((element: Element) =>
        Number(getComputedStyle(element).zIndex),
      )) >
        (await page
          .locator('[role="dialog"]')
          .evaluate((element: Element) =>
            Number(getComputedStyle(element).zIndex),
          )),
      "Confirmation must render above its node editor",
    );
    await review
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true })
      .click();
    assert.equal(writes.length, 0);
    assert.equal((await current()).revision, source.revision + 1);
    await editor
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: en ? "Keep editing" : "继续编辑",
        exact: true,
      })
      .click();
    assert.equal(
      await editor
        .getByLabel(en ? "Node name" : "节点名称", { exact: true })
        .inputValue(),
      "Renamed " + lang,
    );
    await editor
      .getByRole("button", {
        name: en ? "Review node changes" : "检查节点变更",
        exact: true,
      })
      .click();
    review = page.getByRole("alertdialog");
    await review
      .getByText("My all-node subscription", { exact: true })
      .waitFor();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await review.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-node-impact-${lang}.png`,
        ),
        animations: "disabled",
      });
    await review
      .getByRole("button", {
        name: en ? "Save node" : "保存节点",
        exact: true,
      })
      .click();
    await page.getByText("Renamed " + lang, { exact: true }).waitFor();
    assert.equal((await current()).nodes[0].id, id);
    await page
      .getByRole("button", {
        name: (en ? "Edit node " : "编辑节点 ") + "Renamed " + lang,
        exact: true,
      })
      .click();
    editor = page.getByRole("dialog");
    await editor
      .getByRole("combobox", { name: en ? "Protocol" : "协议", exact: true })
      .click();
    await page.getByRole("option", { name: "Trojan", exact: true }).click();
    await editor
      .getByRole("combobox", { name: en ? "Protocol" : "协议", exact: true })
      .click();
    await page
      .getByRole("option", { name: "Shadowsocks", exact: true })
      .click();
    assert.equal(
      await editor
        .getByRole("button", {
          name: en ? "Review node changes" : "检查节点变更",
          exact: true,
        })
        .isEnabled(),
      false,
    );
    await editor
      .getByLabel(en ? "Server address" : "服务器地址", { exact: true })
      .fill("changed.example.invalid");
    await editor
      .getByRole("button", {
        name: en ? "Review node changes" : "检查节点变更",
        exact: true,
      })
      .click();
    review = page.getByRole("alertdialog");
    await review
      .getByText("My all-node subscription", { exact: true })
      .waitFor();
    await review
      .getByRole("button", {
        name: en ? "Save node" : "保存节点",
        exact: true,
      })
      .click();
    await page
      .getByText(
        en
          ? "Connection settings changed, creating a new node ID. Subscriptions fixed to the old node must select it again."
          : "连接参数已变更，生成了新的节点 ID。固定选择原节点的订阅需重新选择。",
        { exact: true },
      )
      .waitFor();
    assert.notEqual((await current()).nodes[0].id, id);
    await page
      .getByRole("button", { name: en ? "Add node" : "添加节点", exact: true })
      .click();
    editor = page.getByRole("dialog");
    await editor
      .getByLabel(en ? "Node name" : "节点名称", { exact: true })
      .fill("Added node");
    await editor
      .getByLabel(en ? "Server address" : "服务器地址", { exact: true })
      .fill("added.example.invalid");
    await editor
      .getByLabel(en ? "Node password" : "节点密码", { exact: true })
      .fill("synthetic-new-node-" + lang);
    await editor
      .getByRole("button", { name: en ? "Save" : "保存", exact: true })
      .click();
    await page.getByText("Added node", { exact: true }).waitFor();
    assert.equal((await current()).nodes.length, 3);
    await page
      .getByRole("button", {
        name: (en ? "Delete node " : "删除节点 ") + "Added node",
        exact: true,
      })
      .click();
    review = page.getByRole("alertdialog");
    await review
      .getByText("My all-node subscription", { exact: true })
      .waitFor();
    await review
      .getByRole("button", {
        name: en ? "Delete node" : "删除节点",
        exact: true,
      })
      .click();
    await page
      .getByText("Added node", { exact: true })
      .waitFor({ state: "hidden" });
    assert.equal((await current()).nodes.length, 2);
    await review.waitFor({ state: "hidden" });
    await page
      .getByRole("heading", { name: en ? "Nodes" : "节点", exact: true })
      .click();
    await page.evaluate(() => window.scrollTo(0, 0));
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
          `source-nodes-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    await page
      .getByRole("tab", {
        name: en ? "Update history" : "更新记录",
        exact: true,
      })
      .click();
    await page
      .getByText(en ? "Deleted source node" : "删除来源节点", { exact: true })
      .waitFor();
    assert.ok(!(await page.content()).includes(secret));
    await page.reload();
    await page
      .getByText(en ? "Added source node" : "添加来源节点", { exact: true })
      .waitFor();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-history-${lang}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    assert.deepEqual(errors, []);
    await context.close();
    const friend = await spaContext(browser, f, origin, lang, "bob"),
      p = await friend.newPage();
    await p.goto(origin + "/#/sources/" + source.id + "?tab=nodes");
    await p.getByText("Renamed " + lang, { exact: true }).waitFor();
    assert.equal(await p.getByRole("tab").count(), 2);
    assert.equal(
      await p
        .getByRole("button", {
          name: en ? "Edit node" : "编辑节点",
          exact: true,
        })
        .count(),
      0,
    );
    await friend.close();
  }
});
