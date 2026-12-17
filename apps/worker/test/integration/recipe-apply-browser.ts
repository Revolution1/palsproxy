import { activateWithKeyboard, launchBrowser, spaContext, assertAuditSurface } from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";


test("applying a template replaces the script, cancels safely, invalidates changed parameters and preserves subscription settings", async (t) => {
  const origin = "http://127.0.0.1:18879",
    f = await circleFixture(t, {
      runtime: true,
      scriptExecution: true,
      origin,
    });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Private source",
      kind: "manual",
      nodes: [
        {
          name: "Tokyo",
          protocol: "ss",
          server: "synthetic.invalid",
          port: 443,
          password: "test-only",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  const script = await (
    await f.request("/recipes", "alice", "POST", {
      name: "Keep my groups",
      bundle: {
        sdk_version: "1",
        target: "clash-meta",
        payload: {
          kind: "script",
          language: "javascript",
          parameterDefinitions: {
            label: { type: "string", label: "Group", default: "Default group" },
          },
          source:
            "export default ctx=>({sdk_version:'1',target:'clash-meta',nodes:ctx.nodes.map(n=>({ref:n.ref})),groups:[{id:'main',name:ctx.params.label,type:'select',members:ctx.nodes.map(n=>({kind:'node',ref:n.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'main'}}]})",
        },
      },
    })
  ).json();
  const bundle = {
    sdk_version: "1",
    target: "clash-meta",
    payload: {
      kind: "template",
      format: "json",
      parameterDefinitions: {
        port: { type: "number", label: "Port", default: 7894 },
      },
      source: JSON.stringify({
        schema_version: 1,
        base: {},
        parameter_bindings: { "mixed-port": "port" },
        groups: [{id:"main",name:"Daily",type:"select",members:[{kind:"nodes"}]}],
        rules: [{type:"MATCH",policy:{kind:"group",id:"main"}}],
      }),
    },
  };
  const asset = await (
    await f.request("/recipes", "alice", "POST", {
      name: "Daily template",
      bundle,
    })
  ).json();
  assert.equal(
    (
      await f.request(
        `/recipes/${asset.id}/versions`,
        "alice",
        "POST",
        bundle,
        { "If-Match": '"1"' },
      )
    ).status,
    201,
  );
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      response = await f.request("/subscriptions", "alice", "POST", {
        name: "Travel " + lang,
        target: "clash-meta",
        inputs: [
          { source_id: source.id, required: true, selector: { mode: "all" } },
        ],
        script: {
          recipe_id: script.id,
          version: 1,
          params: { label: "My group" },
        },
      });
    assert.equal(response.status, 201, await response.clone().text());
    const created = await response.json();
    assert.equal(
      (
        await f.request(
          `/subscriptions/${created.id}/status`,
          "alice",
          "PUT",
          { status: "paused" },
          { "If-Match": '"1"' },
        )
      ).status,
      200,
    );
    const before = await (
      await f.request("/subscriptions/" + created.id, "alice")
    ).json();
    const token = await f.db
      .prepare("SELECT token_hash FROM subscriptions WHERE id=?")
      .bind(created.id)
      .first();
    const context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    const shot = async (name: string) => {
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `${name}-${lang}.png`,
          ),
          fullPage: false,
          animations: "disabled",
        });
    };
    await page.goto(origin + `/#/recipes/${asset.id}/versions/2`);
    await activateWithKeyboard(
      page.getByRole("link", {
        name: en ? "Apply to a subscription" : "应用到订阅",
        exact: true,
      }),
    );
    await page
      .getByRole("heading", {
        name: en ? "Choose a subscription" : "选择目标订阅",
        exact: true,
      })
      .waitFor();
    await shot("asset-apply-picker");
    await activateWithKeyboard(
      page.getByRole("button", {
        name: (en ? "Choose " : "选择 ") + before.name,
        exact: true,
      }),
    );
    await page
      .getByRole("heading", {
        name: (en ? "Target subscription: " : "目标订阅：") + before.name,
        exact: true,
      })
      .waitFor();
    await page
      .getByRole("link")
      .filter({ hasText: "Keep my groups" })
      .waitFor();
    await shot("asset-apply-proposal");
    const apply = page.getByRole("button", {
      name: en ? "Confirm application" : "确认应用到订阅",
      exact: true,
    });
    assert.equal(await apply.isEnabled(), false);
    assert.equal(
      await page.getByLabel("Port", { exact: true }).inputValue(),
      "7894",
    );
    const run = page.getByRole("button", {
      name: en ? "Preview routing" : "预览分流结果",
      exact: true,
    });
    await activateWithKeyboard(run);
    await apply.waitFor();
    await page.waitForFunction(() =>
      [...document.querySelectorAll("button")].some(
        (b) =>
          ["Confirm application", "确认应用到订阅"].includes(
            b.textContent ?? "",
          ) && !b.disabled,
      ),
    );
    assert.equal(
      (await (await f.request("/subscriptions/" + created.id, "alice")).json())
        .revision,
      before.revision,
    );
    await page.getByLabel("Port", { exact: true }).fill("7910");
    assert.equal(await apply.isEnabled(), false);
    await activateWithKeyboard(run);
    await page.waitForFunction(() =>
      [...document.querySelectorAll("button")].some(
        (b) =>
          ["Confirm application", "确认应用到订阅"].includes(
            b.textContent ?? "",
          ) && !b.disabled,
      ),
    );
    await apply.scrollIntoViewIfNeeded();
    await shot("asset-apply-preview");
    await activateWithKeyboard(apply);
    const dialog = page.getByRole("alertdialog");
    await shot("asset-apply-confirm");
    await activateWithKeyboard(
      dialog.getByRole("button", { name: en ? "Cancel" : "取消", exact: true }),
    );
    // The closing alert and its trigger have identical button labels.
    await dialog.waitFor({ state: "detached" });
    await page.waitForFunction((label:string)=>document.activeElement?.textContent===label,
      en ? "Confirm application" : "确认应用到订阅");
    assert.equal(
      (await (await f.request("/subscriptions/" + created.id, "alice")).json())
        .revision,
      before.revision,
    );
    await activateWithKeyboard(apply);
    await activateWithKeyboard(
      dialog.getByRole("button", {
        name: en ? "Confirm application" : "确认应用到订阅",
        exact: true,
      }),
    );
    await page.waitForURL((url: URL) =>
      url.hash.includes("/subscriptions/" + created.id),
    );
    await page
      .getByText(
        en
          ? "Processing configuration applied. Subscription links are unchanged."
          : "处理配置已应用，订阅链接保持不变。",
        { exact: true },
      )
      .waitFor();
    const after = await (
      await f.request("/subscriptions/" + created.id, "alice")
    ).json();
    assert.equal(after.revision, before.revision + 1);
    assert.deepEqual(after.template, {
      recipe_id: asset.id,
      version: 2,
      params: { port: 7910 },
    });
    assert.equal(after.script,null);
    for (const field of [
      "inputs",
      "name",
      "status",
      "record",
      "default_link_status",
      "link_count",
    ])
      assert.deepEqual(after[field], before[field]);
    assert.deepEqual(
      await f.db
        .prepare("SELECT token_hash FROM subscriptions WHERE id=?")
        .bind(created.id)
        .first(),
      token,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    if (en) {
      await page.goto(
        origin +
          `/#/recipes/${asset.id}/versions/1/apply?subscription=${created.id}`,
      );
      await activateWithKeyboard(
        page.getByRole("button", { name: "Preview routing", exact: true }),
      );
      await page.waitForFunction(() =>
        [...document.querySelectorAll("button")].some(
          (b) => b.textContent === "Confirm application" && !b.disabled,
        ),
      );
      assert.equal(
        (
          await f.request(
            "/subscriptions/" + created.id + "/status",
            "alice",
            "PUT",
            { status: "active" },
            { "If-Match": JSON.stringify(String(after.revision)) },
          )
        ).status,
        200,
      );
      await activateWithKeyboard(
        page.getByRole("button", { name: "Confirm application", exact: true }),
      );
      await activateWithKeyboard(
        page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Confirm application", exact: true }),
      );
      await page
        .getByText(
          "The subscription changed. Read and reload the latest configuration, then preview and confirm again. Nothing is overwritten automatically.",
          { exact: true },
        )
        .waitFor();
      assert.equal(
        await page
          .getByRole("button", { name: "Confirm application", exact: true })
          .isEnabled(),
        false,
      );
      const conflicted = await (
        await f.request("/subscriptions/" + created.id, "alice")
      ).json();
      assert.equal(conflicted.revision, after.revision + 1);
      assert.deepEqual(conflicted.template, after.template);
      assert.equal(conflicted.status, "active");
      assert.equal(
        await page
          .getByRole("heading", { name: "Processing result", exact: true })
          .count(),
        0,
      );
      await shot("asset-apply-conflict");
      const reload = async () => {
        await activateWithKeyboard(
          page.getByRole("button", { name: "Reload and review", exact: true }),
        );
        await activateWithKeyboard(
          page
            .getByRole("alertdialog")
            .getByRole("button", { name: "Discard and leave", exact: true }),
        );
        await page
          .getByRole("button", { name: "Preview routing", exact: true })
          .waitFor();
      };
      await reload();
      await activateWithKeyboard(
        page.getByRole("button", { name: "Preview routing", exact: true }),
      );
      await page.waitForFunction(() =>
        [...document.querySelectorAll("button")].some(
          (b) => b.textContent === "Confirm application" && !b.disabled,
        ),
      );
      let writes = 0;
      await context.route(
        origin + "/api/v1/subscriptions/" + created.id,
        async (route: any) => {
          const req = route.request();
          if (req.method() !== "PUT") {
            await route.fallback();
            return;
          }
          writes++;
          const result = await f.dispatch(req.url(), {
            method: "PUT",
            headers: await req.allHeaders(),
            body: req.postData(),
          });
          assert.equal(result.status, 200, await result.clone().text());
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              error: {
                code: "internal_error",
                message: "Response lost",
                retryable: true,
              },
            }),
          });
        },
      );
      await activateWithKeyboard(
        page.getByRole("button", { name: "Confirm application", exact: true }),
      );
      await activateWithKeyboard(
        page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Confirm application", exact: true }),
      );
      await page
        .getByText(
          "The save result could not be confirmed. Read the latest configuration to check it before applying again.",
          { exact: true },
        )
        .waitFor();
      assert.equal(writes, 1);
      await reload();
      await page
        .getByText(
          "This subscription already uses this version and parameters. No update is needed.",
          { exact: true },
        )
        .waitFor();
      assert.equal(
        await page
          .getByRole("button", { name: "Confirm application", exact: true })
          .isEnabled(),
        false,
      );
      assert.equal(writes, 1);
      assert.equal(
        (
          await (
            await f.request("/subscriptions/" + created.id, "alice")
          ).json()
        ).revision,
        conflicted.revision + 1,
      );
    }
    const pending = [];
    for (const suffix of ["work", "other"]) {
      const name = `Existing ${suffix} ${lang}`;
      const queued = await f.request("/subscriptions", "alice", "POST", {
        name,
        target: "clash-meta",
        inputs: [{ source_id: source.id, required: true, selector: { mode: "all" } }],
        template: { recipe_id: asset.id, version: 1, params: { port: 7902 } },
      });
      assert.equal(queued.status, 201, await queued.clone().text());
      pending.push(await queued.json());
    }
    await page.goto(origin + `/#/recipes/${asset.id}/versions/2`);
    await activateWithKeyboard(page.getByRole("button", {
      name: en ? "Update subscriptions using this recipe" : "更新正在使用此编排的订阅",
      exact: true,
    }));
    const batch = page.getByRole("dialog");
    for (const sub of pending) await batch.getByText(sub.name, { exact: true }).waitFor();
    await shot("asset-apply-all");
    await activateWithKeyboard(batch.getByRole("button", {
      name: en ? "Update listed subscriptions" : "更新列表中的订阅",
      exact: true,
    }));
    await batch.waitFor({ state: "hidden" });
    for (const sub of pending) {
      const updated = await (await f.request("/subscriptions/" + sub.id, "alice")).json();
      assert.equal(updated.template.version, 2);
      assert.deepEqual(updated.template.params, { port: 7902 });
      assert.deepEqual(updated.script, sub.script);
    }
    await assertAuditSurface(page);
    await context.close();
  }
});
