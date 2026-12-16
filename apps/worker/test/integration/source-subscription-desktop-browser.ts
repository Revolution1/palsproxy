import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("shared control sizes and detail tab spacing on resource pages", async (t) => {
  const origin = "http://127.0.0.1:18637";
  const f = await circleFixture(t, { runtime: true, origin });
  const created = await f.request("/machines", "alice", "POST", { name: "Layout server" });
  assert.equal(created.status, 201);
  const { id } = await created.json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await spaContext(browser, f, origin, "zh-CN");
  const page: Page = await context.newPage();
  const main = page.getByRole("main");

  async function checkFilterRow(controls: Locator[], width: number) {
    await Promise.all(controls.map((control) => control.waitFor({ state: "visible" })));
    // Read the whole row in one animation frame, including while summaries load above it.
    const row = controls.reduce((all, control) => all.or(control));
    const boxes = await row.evaluateAll((elements) => elements.map((el) => {
      const { y, height } = el.getBoundingClientRect();
      return { y, height, control: el.getAttribute("aria-label") ?? el.id ?? el.tagName };
    }));
    const route = new URL(page.url()).hash;
    assert.equal(boxes.length, controls.length);
    for (const box of boxes) {
      if (width === 1440) {
        assert.equal(box.height, 36, route + " desktop control height");
        assert.ok(Math.abs(box.y - boxes[0].y) <= 1, route + " desktop control alignment " + JSON.stringify(boxes));
      } else {
        assert.ok(box.height >= 44, route + " mobile control target");
      }
    }
  }

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    await page.goto(origin + "/#/machines");
    await checkFilterRow([
      main.getByRole("textbox", { name: "搜索服务器名称" }),
      main.getByRole("combobox", { name: "控制连接" }),
      main.locator('form button[type="submit"]'),
    ], width);
    await page.goto(origin + "/#/subscriptions?status=active");
    await checkFilterRow([
      main.getByRole("textbox", { name: "搜索订阅名称" }),
      main.getByRole("combobox", { name: "订阅状态" }),
      main.getByRole("link", { name: "浏览可用来源", exact: true }),
    ], width);
  }

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(origin + "/#/machines/" + id);
  const tab = main.getByRole("tab", { selected: true }).first();
  await tab.waitFor();
  const spacing = await tab.evaluate((active) => {
    const strip = active.closest('[role="tablist"]')!;
    const group = strip.closest('[data-slot="tabs"]')!;
    const content = document.getElementById(active.getAttribute("aria-controls")!)!;
    return {
      visibleGap: content.getBoundingClientRect().top - strip.getBoundingClientRect().bottom,
      layoutGap: parseFloat(getComputedStyle(group).rowGap),
      hiddenPanelsWithLayout: Array.from(group.querySelectorAll('[role="tabpanel"][hidden]'))
        .filter((panel) => panel.getClientRects().length > 0).length,
    };
  });
  assert.ok(Math.abs(spacing.visibleGap - spacing.layoutGap) <= 2, JSON.stringify(spacing));
  assert.equal(spacing.hiddenPanelsWithLayout, 0);
});

test("desktop members create and edit subscriptions without changing their link", async (t) => {
  const origin = "http://127.0.0.1:18637";
  const expiresAt = Math.floor(Date.now() / 1000) + 30 * 86_400;
  const f = await circleFixture(t, {
    runtime: true,
    origin,
    outboundService: async () =>
      new Response(
        "ss://" +
          btoa("aes-128-gcm:synthetic-desktop-browser") +
          "@edge.example.invalid:443#Streaming",
        {
          headers: {
            "Subscription-Userinfo":
              `upload=1073741824; download=9663676416; total=107374182400; expire=${expiresAt}`,
          },
        },
      ),
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const screenshots =
    process.env.PALSPROXY_SCREENSHOT_DIR ??
    (await mkdtemp(join(tmpdir(), "palsproxy-desktop-browser-")));
  await mkdir(screenshots, { recursive: true });
  const sources: { id: string; name: string }[] = [];
  for (const name of ["Daily routes", "Game routes", "Company routes"]) {
    const response = await f.request("/sources", "alice", "POST", {
      name,
      kind: "manual",
      nodes: [
        {
          name,
          protocol: "ss",
          server: "node.example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic-desktop-browser",
        },
      ],
    });
    assert.equal(response.status, 201);
    sources.push(await response.json());
  }
  const company = await (
    await f.request("/sources/" + sources[2].id, "alice")
  ).json();
  assert.equal(
    (
      await f.request(
        "/sources/" + company.id,
        "alice",
        "PATCH",
        {
          name: company.name,
          status: company.status,
          sharing: company.sharing,
          purposes: [{ name: "Company infra", suffix: "corp.example.invalid" }],
        },
        { "If-Match": '"' + company.revision + '"' },
      )
    ).status,
    200,
  );
  const upstreamResponse = await f.request("/sources", "alice", "POST", {
    name: "Streaming provider",
    kind: "subscription_url",
    url: "https://upstream.example.invalid/subscription",
  });
  assert.equal(upstreamResponse.status, 201);
  const upstream = await upstreamResponse.json();
  for (const name of ["Daily plan", "Weekend plan"]) {
    const response = await f.request("/subscriptions", "alice", "POST", {
      name,
      inputs: [
        {
          source_id: sources[0].id,
          required: false,
          selector: { mode: "all" },
        },
      ],
    });
    assert.equal(response.status, 201);
    if (name === "Weekend plan") {
      const item = await response.json();
      assert.equal(
        (
          await f.request(
            `/subscriptions/${item.id}/status`,
            "alice",
            "PUT",
            { status: "paused" },
            { "If-Match": '"' + item.revision + '"' },
          )
        ).status,
        200,
      );
    }
  }

  for (const language of ["zh-CN", "en"]) {
    const en = language === "en";
    const context = await spaContext(browser, f, origin, language);
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(origin + "/#/sources");
      await page
        .getByRole("button", { name: "Streaming provider", exact: true })
        .waitFor();
      await page.locator("article").filter({hasText:"Streaming provider"})
        .getByText(en ? "Usable" : "可用", { exact: true })
        .waitFor();
      const synced = await (
        await f.request("/sources/" + upstream.id, "alice")
      ).json();
      assert.equal(synced.remote.sync.state, "succeeded");
      assert.equal(synced.remote.usage.total, 107374182400);
      await page.screenshot({
        path: join(screenshots, `source-list-desktop-${language}.png`),
        fullPage: true,
        animations: "disabled",
      });
      const upstreamCard = page.locator("article").filter({
        has: page.getByRole("button", {
          name: "Streaming provider",
          exact: true,
        }),
      });
      await upstreamCard
        .getByRole("button", {
          name: en ? "View source" : "查看来源",
          exact: true,
        })
        .click();
      await page
        .getByRole("heading", { name: "Streaming provider", exact: true })
        .waitFor();
      await page.goto(origin + "/#/sources");
      await upstreamCard
        .getByRole("button", {
          name: en ? "Use in subscription" : "用于订阅",
          exact: true,
        })
        .click();
      await page
        .getByRole("dialog")
        .getByRole("button", {
          name: en ? "Create subscription" : "创建订阅",
          exact: true,
        })
        .waitFor();
      await page.keyboard.press("Escape");
      await page.goto(origin + "/#/subscriptions");
      await page
        .getByRole("link", { name: "Weekend plan", exact: true })
        .waitFor();
      await page.screenshot({
        path: join(screenshots, `subscription-list-desktop-${language}.png`),
        fullPage: true,
        animations: "disabled",
      });
      const pausedCard = page.locator("article").filter({
        has: page.getByRole("link", { name: "Weekend plan", exact: true }),
      });
      assert.equal(
        await pausedCard
          .getByRole("button", {
            name: en ? "Copy link" : "复制链接",
            exact: true,
          })
          .isDisabled(),
        true,
      );
      await page.goto(origin + "/#/sources");
      await page
        .getByRole("button", {
          name: en ? "Add source" : "添加来源",
          exact: true,
        })
        .click();
      await page.getByRole("dialog").getByRole("textbox").first().waitFor();
      await page.screenshot({
        path: join(screenshots, `source-create-desktop-${language}.png`),
        animations: "disabled",
      });
      await page.keyboard.press("Escape");

      await page.goto(origin + "/#/subscriptions/new");
      const name = page.getByRole("textbox", {
        name: en ? "Subscription name" : "订阅名称",
        exact: true,
      });
      await name.fill(en ? "My daily subscription" : "我的日常订阅");
      for (const source of sources)
        await page
          .getByRole("checkbox", { name: source.name, exact: false })
          .check();
      await name.blur();
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await page.screenshot({
        path: join(screenshots, `subscription-create-desktop-${language}.png`),
        animations: "disabled",
      });
      const privacy = page.getByRole("button", {
        name: en ? "Usage records and privacy" : "使用记录与隐私", exact: true,
      });
      await privacy.click();
      assert.equal(await privacy.getAttribute("aria-expanded"), "true");
      const contentId = await privacy.getAttribute("aria-controls");
      assert(contentId);
      const details = page.locator('[id="' + contentId + '"]');
      await details.waitFor();
      assert.ok((await details.innerText()).trim());
      await privacy.click();
      await details.waitFor({state: "hidden"});
      await page
        .getByRole("button", {
          name: en ? "Create subscription" : "创建订阅",
          exact: true,
        })
        .click();
      await page.waitForURL(/#\/subscriptions\/[a-f0-9-]+$/);
      const id = page.url().split("/subscriptions/")[1];
      const oldLink = await (
        await f.request(`/subscriptions/${id}/link`, "alice")
      ).json();
      assert.equal(typeof oldLink.url, "string");

      await page.getByRole("button",{name:en?"More actions":"更多操作"}).click();
      await page
        .getByRole("menuitem", {
          name: en ? "Rename" : "重命名",
          exact: true,
        })
        .first()
        .click();
      await name.waitFor();
      const summary = page.getByRole("region", {
        name: en ? "Review changes" : "保存前检查",
        exact: true,
      });
      const candidates = page.getByRole("region", {
        name: en ? "Candidate node changes" : "候选节点变化",
        exact: true,
      });
      assert.equal(await summary.count(), 0);
      const scrollBeforeEdit = await page.evaluate(() => scrollY);
      const updatedName = en
        ? "Updated daily subscription"
        : "已更新的日常订阅";
      await name.fill(updatedName);
      await page
        .getByRole("dialog")
        .getByRole("button", { name: en ? "Done" : "完成", exact: true })
        .click();
      await summary.waitFor();
      assert.equal(await candidates.count(), 0);
      const save = page.getByRole("button", {
        name: en ? "Save and update" : "保存并更新",
        exact: true,
      });
      assert.equal(await page.evaluate(() => scrollY), scrollBeforeEdit);
      assert.equal(
        await save.evaluate((button: HTMLElement) => {
          const bounds = button.getBoundingClientRect();
          return (
            bounds.top >= 0 &&
            bounds.bottom <= innerHeight &&
            button.contains(
              document.elementFromPoint(
                bounds.left + bounds.width / 2,
                bounds.top + bounds.height / 2,
              ),
            )
          );
        }),
        true,
        "renaming must leave Save visible and clickable without scrolling",
      );

      // Removing and restoring the last binding keeps its order unchanged.
      const manage = page.getByRole("button", {
        name: en ? "Manage sources" : "管理来源", exact:true,
      });
      const drawer = page.getByRole("dialog");
      const done = drawer.getByRole("button",{name:en?"Done":"完成",exact:true});
      await manage.click();
      const selected = drawer.getByRole("checkbox", {
        name: sources.at(-1)!.name,
        exact: false,
      });
      await selected.uncheck();
      await done.click();
      await candidates.waitFor();
      await manage.click();
      await selected.check();
      await done.click();
      await candidates.waitFor({ state: "hidden" });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await page.screenshot({
        path: join(screenshots, `subscription-edit-desktop-${language}.png`),
        animations: "disabled",
      });
      await save.click();
      await name.waitFor({ state: "hidden" });
      await page.getByRole("heading", {name: updatedName, exact: true}).waitFor();
      const trail = page.getByRole("navigation", {name: en ? "Breadcrumb" : "面包屑导航"});
      assert.equal(await trail.locator('[aria-current="page"]').innerText(), updatedName);
      assert.ok((await page.title()).startsWith(updatedName + " · "));
      const updated = await (
        await f.request(`/subscriptions/${id}`, "alice")
      ).json();
      assert.equal(updated.name, updatedName);
      const newLink = await (
        await f.request(`/subscriptions/${id}/link`, "alice")
      ).json();
      assert.equal(newLink.url, oldLink.url);
      assert.equal(newLink.status, "active");

      await page.goto(origin + "/#/sources/" + sources[0].id);
      await page.getByRole("button", { name: en ? "More actions" : "更多操作", exact: true }).click();
      await page.getByRole("menuitem", {
          name: en ? "Edit name and purposes" : "编辑名称和用途",
          exact: true,
        })
        .click();
      const sourceName = page.getByRole("textbox", {
        name: en ? "Source name" : "来源名称",
        exact: true,
      });
      await sourceName.waitFor();
      assert.equal(await trail.locator('[aria-current="page"]').innerText(), en ? "Edit name and purposes" : "编辑名称和用途");
      await page.screenshot({
        path: join(screenshots, `source-edit-desktop-${language}.png`),
        animations: "disabled",
      });
      await sourceName.fill("Updated daily routes " + language);
      await page
        .getByRole("button", { name: en ? "Save" : "保存", exact: true })
        .click();
      await sourceName.waitFor({ state: "hidden" });
      const source = await (
        await f.request("/sources/" + sources[0].id, "alice")
      ).json();
      assert.equal(source.name, "Updated daily routes " + language);
      sources[0].name = source.name;
    } finally {
      await context.close();
    }
  }
});
