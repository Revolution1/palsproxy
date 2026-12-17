import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("smart routing preferences survive a reload and update the same subscription link", async (t) => {
  const origin = "http://127.0.0.1:18872";
  const f = await circleFixture(t, { runtime: true, origin, scriptExecution:true });
  const source = await f.request("/sources", "alice", "POST", {
    name: "Smart exits",
    kind: "manual",
    nodes: ["美国 CN2 GIA", "香港 01", "Tokyo 02"].map((name, i) => ({
      name,
      protocol: "ss",
      server: "test.invalid",
      port: 443 + i,
      cipher: "aes-128-gcm",
      password: "synthetic" + i,
    })),
  });
  assert.equal(source.status, 201);
  const copy = await f.request("/builtin-recipes/select-all/copies","alice","POST",{name:"All nodes",version:1});
  assert.equal(copy.status,201);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      ctx = await spaContext(browser, f, origin, lang),
      page = await ctx.newPage();
    page.setDefaultTimeout(9000);
    await page.goto(origin + "/#/subscriptions/new");
    await page.getByRole("checkbox", { name: /Smart exits/ }).check();
    const action = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const official = action(en ? "Official smart routing" : "官方智能分流");
    await official.click();
    await page.getByRole("menuitem", { name: en ? "View source" : "查看源码", exact:true }).click();
    await page
      .getByRole("dialog")
      .locator("pre")
      .getByText(/builtinRecipe/)
      .first()
      .waitFor();
    await page.keyboard.press("Escape");
    await official.click();
    await page.getByRole("menuitem",{name: en ? "Copy and customize" : "复制并自定义",exact:true}).click();
    await action(en ? "Copy to my library" : "复制到我的资产").click();
    await page
      .getByRole("link", { name: en ? /Open your new script/ : /打开个人脚本/ })
      .waitFor();
    assert.ok(page.url().endsWith("/subscriptions/new"));
    const change=action(en?"Change template":"更换模板");
    await change.click();
    const picker=page.getByRole("dialog");
    await picker.getByRole("button",{name:/All nodes/}).click();
    await picker.getByRole("button",{name:en?"Use plan":"选用方案",exact:true}).click();
    await page.getByText(/All nodes ·/).waitFor();
    await change.click();
    await picker.getByRole("button",{name:/JavaScript/}).first().click();
    await page.getByRole("combobox",{name:"Netflix",exact:true}).click();
    await page.getByRole("option",{name:/\(JP\)/}).click();
    assert.equal(await page.getByText(/All nodes ·/).count(),0);
    const response=page.waitForResponse((r:any)=>r.url().endsWith("/versions/1/preview"));
    await action(en?"Preview routing":"预览分流结果").click();
    assert.equal((await response).status(),200);
    if(process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,"custom-plan-"+lang+".png"),animations:"disabled"});
    await action(en?"Restore smart routing":"恢复官方智能分流").click();
    await action(en ? "Configure parameters" : "配置参数").click();
    const netflix = page.getByRole("combobox", {
      name: "Netflix",
      exact: true,
    });
    await netflix.click();
    await page.getByRole("option", { name: /\(JP\)/ }).click();
    assert.match(await netflix.innerText(), /JP/);

    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          "smart-" + lang + ".png",
        ),
        animations: "disabled",
      });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await page
      .getByRole("button", {
        name: en ? "Create subscription" : "创建订阅",
        exact: true,
      })
      .click();
    await page.waitForURL(/#\/subscriptions\/[a-f0-9-]+$/);
    const id = page.url().split("/subscriptions/")[1],
      path = "/subscriptions/" + id;
    const link = await (await f.request(path + "/link", "alice")).json();
    const read = async () => {
      const r = await f.dispatch(link.url, { method: "GET", headers: {} });
      assert.equal(r.status, 200);
      const yaml = await r.text();
      assert.match(yaml, /DOMAIN-SUFFIX,openai.com,G-openai OpenAI/);
      return yaml.split("G-service-netflix Netflix")[1].split("  - name:")[0];
    };
    assert.match(await read(), /Tokyo 02/);
    await page.goto(origin + "/#/subscriptions/" + id + "?tab=advanced");
    await page.reload();
    await netflix.waitFor();
    assert.match(await netflix.innerText(), /JP/);
    const tokyo=page.getByRole("checkbox",{name:/Tokyo 02/});
    await action(en ? "Netflix candidates (1)" : "Netflix 的候选节点（1）").click();
    await page.getByRole("dialog").getByText("Tokyo 02", {exact:true}).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({state:"hidden"});
    await tokyo.click();
    await page.getByRole("status").filter({hasText:/Netflix/}).waitFor();
    await netflix.click();
    await page.getByRole("option", { name: /\(HK\)/ }).click();
    const update = page.waitForResponse(
      (r: any) => r.request().method() === "PUT" && r.url().endsWith(path),
    );
    await page
      .getByRole("button", {
        name: en ? "Save and update" : "保存并更新",
        exact: true,
      })
      .click();
    assert.equal((await update).status(), 200);
    assert.match(await read(), /香港 01/);
    const updated = await (await f.request(path,"alice")).json();
    assert.equal(updated.inputs[0].selector.mode,"all");
    assert.equal(updated.inputs[0].selector.excluded_node_ids.length,1);
    const download = await f.dispatch(link.url,{method:"GET",headers:{}});
    assert.doesNotMatch(await download.text(),/Tokyo 02/);
    await page.reload();
    await tokyo.waitFor();
    assert.equal(await tokyo.isChecked(),false);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await ctx.close();
  }
});
