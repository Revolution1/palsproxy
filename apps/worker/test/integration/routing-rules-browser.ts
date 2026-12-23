import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import {
  activateWithKeyboard,
  launchBrowser,
  spaContext,
} from "../fixtures/spa-browser.ts";

test("reference a built-in set and change its active data on the original link", async (t) => {
  const origin = "http://127.0.0.1:18876";
  const f = await circleFixture(t, { runtime: true, origin });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Example",
      kind: "manual",
      nodes: [
        {
          name: "Singapore",
          protocol: "ss",
          server: "node.example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic",
        },
      ],
    })
  ).json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const r = await f.request("/subscriptions", "alice", "POST", {
      name: "Rule set " + lang,
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
      routing: {
        custom: {
          groups: [
            {
              id: "daily",
              name: "Daily",
              type: "select",
              members: [{ kind: "nodes" }],
            },
          ],
          rules: [{ type: "MATCH", policy: { kind: "group", id: "daily" } }],
        },
      },
    });
    assert.equal(r.status, 201);
    const path = "/subscriptions/" + (await r.json()).id;
    const link = await (await f.request(path + "/link", "alice")).json();
    const download = async () => {
      const r = await f.dispatch(link.url, { method: "GET", headers: {} });
      assert.equal(r.status, 200);
      return r.text();
    };
    const ctx = await spaContext(browser, f, origin, lang);
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const screenshot = async (name: string, locator: any) => {
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await locator.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            name + "-" + lang + ".png",
          ),
          animations: "disabled",
        });
    };
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.goto(origin + "/#" + path);
    await button(en ? "Add rules" : "添加规则").click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("combobox", { name: en ? "Match" : "匹配条件", exact: true })
      .click();
    await page.getByRole("option", { name: /RULE-SET/ }).click();
    await dialog.getByText(/74/).waitFor();
    await screenshot("reference", dialog);
    await dialog
      .getByRole("button", { name: en ? "Done" : "完成", exact: true })
      .click();
    const update = page.waitForResponse(
      (res: any) =>
        res.request().method() === "PUT" && res.url().endsWith(path),
    );
    await button(en ? "Save and update" : "保存并更新").click();
    assert.equal((await update).status(), 200);
    const before = await download();
    assert(before.includes("DOMAIN-SUFFIX,binance.info,G-daily"));
    await ctx.close();

    const admin = await spaContext(browser, f, origin, lang, "owner");
    const site = await admin.newPage();
    site.setDefaultTimeout(10000);
    const title = en ? "Built-in rule sets" : "内置规则集";
    await site.goto(origin + "/#/admin/site");
    await site.locator("#site-description").waitFor();
    assert.equal(
      await site.locator("#rules-domains, #refresh-egresses").count(),
      0,
    );
    if (en) await site.getByRole("button", { name: "Open navigation" }).click();
    await site.getByRole("link", { name: title, exact: true }).click();
    const panel = site.getByRole("region", { name: title });
    const binance = panel.getByRole("link", { name: en ? /Binance/ : /币安/ });
    await binance.waitFor();
    if (en)
      assert.equal(await site.locator("#rules-domains").isVisible(), false);
    await activateWithKeyboard(binance);
    await site.waitForURL("**/#/admin/routing-rules?service=binance");
    const action = (name: string) =>
      panel.getByRole("button", { name, exact: true });
    const field = site.locator("#rules-domains");
    const original = await field.inputValue();
    const domain = "feed.example.invalid";
    await field.fill(domain + "\n" + original);
    if (en) {
      await site.goBack();
      await binance.click();
      await action("Back to services").click();
    } else {
      await panel.getByRole("link", { name: /OKX/ }).click();
      await panel.getByRole("heading", { name: "OKX" }).waitFor();
    }
    await binance.click();
    await panel
      .getByRole("heading", { name: en ? "Binance" : "币安" })
      .waitFor();
    assert.equal(await field.inputValue(), domain + "\n" + original);
    if (!en) {
      await site
        .getByRole("link", { name: "订阅抓取代理", exact: true })
        .click();
      await site.getByRole("alertdialog").getByText("继续编辑").click();
      assert.equal(await field.inputValue(), domain + "\n" + original);
    }
    await screenshot("hot-rules", panel);
    assert.equal(
      await site.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await action(en ? "Review changes" : "预览变更").click();
    await panel.getByText("+ " + domain).waitFor();
    assert(!(await download()).includes(domain));
    const activate = async () => {
      const saved = site.waitForResponse(
        (res: any) =>
          res.request().method() === "PUT" &&
          res.url().endsWith("/admin/routing-rules"),
      );
      await action(en ? "Activate changes" : "确认启用").click();
      assert.equal((await saved).status(), 200);
      await field.waitFor();
    };
    await activate();
    assert((await download()).includes("DOMAIN-SUFFIX," + domain + ",G-daily"));
    await site.reload();
    await field.waitFor();
    assert.equal(await field.inputValue(), domain + "\n" + original);
    await action(en ? "Review rollback" : "预览回退").click();
    await panel.getByText("− " + domain).waitFor();
    await activate();
    assert.equal(await download(), before);
    if (!en) {
      await site.goto(origin + "/#/activity");
      await site
        .locator('.event-row a[href="#/admin/routing-rules"]')
        .first()
        .click();
      await panel.getByRole("heading", { name: title }).waitFor();
    }
    await admin.close();
  }
});
