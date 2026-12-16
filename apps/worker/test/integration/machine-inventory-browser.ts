import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { sharedManagedSource } from "../fixtures/managed-record.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import { digest } from "../../src/services/setup.ts";
test("server inventory separates control/configuration, links counts and retains the last snapshot on transient errors", async (t) => {
  const origin = "http://127.0.0.1:18891",
    f = await circleFixture(t, { runtime: true, origin }),
    id = await sharedManagedSource(f);
  const snapshot = await (
      await f.request("/machines/" + id + "/nodes", "alice")
    ).json(),
    node = snapshot.items[0];
  assert.equal(
    (
      await f.request(
        `/machines/${id}/nodes/${node.node_id}/state`,
        "alice",
        "PUT",
        { node_revision: node.revision, paused: true },
        { "If-Match": `"${snapshot.machine_revision}"` },
      )
    ).status,
    200,
  );
  const token = "pm_" + "f".repeat(64);
  await f.db
    .prepare(
      "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
    )
    .bind(crypto.randomUUID(), id, await digest(token))
    .run();
  assert.equal(
    (
      await f.request(
        "/agent/heartbeat",
        "unknown",
        "POST",
        {
          boot_id: crypto.randomUUID(),
          sequence: 1,
          sampled_at: new Date().toISOString(),
          agent_version: "test",
          applied_revision: snapshot.desired_revision + 1,
          core_state: "stopped",
        },
        { Authorization: "Bearer " + token },
      )
    ).status,
    200,
  );
  for(let i=0;i<4;i++) assert.equal((await f.request('/agent/heartbeat','unknown','POST',{
 boot_id:'11111111-1111-4111-8111-111111111111',sequence:i+1,sampled_at:new Date(Date.now()-40000+i*10000).toISOString(),agent_version:'test',applied_revision:snapshot.desired_revision+1,core_state:'stopped',resources:{scope:'system_visible',cpu:{percent:20+i*10,interval_ms:10000},memory:null}
 },{Authorization:'Bearer '+token})).status,200);
 await f.request("/machines", "bob", "POST", { name: "Private Bob server" });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    await page.goto(origin + "/#/machines");
    const count = en
      ? "1 current · 1 paused · 0 archived"
      : "当前 1 · 暂停 1 · 归档 0";
    const counts = page.getByRole("link", { name: count, exact: true });
    await counts.waitFor();
    assert.equal(await counts.innerText(), "1/1/0");
    const help = counts.locator("..").getByRole("button");
    await help.scrollIntoViewIfNeeded();
    if (en) await help.click();
    else await help.focus();
    const tip = page.getByRole("tooltip");
    await tip.waitFor();
    assert.ok((await tip.innerText()).includes(count));
    await page.keyboard.press("Escape");
    const report = page.getByRole("button", { name: en ? /Configuration report · Stopped/ : /配置上报 · 已停止/ });
    assert.equal(await report.locator('[data-slot="badge"]').getAttribute("data-variant"), "secondary");
    await report.scrollIntoViewIfNeeded();
    if (en) await report.click();
    else await report.hover();
    await tip.waitFor();
    assert.ok((await tip.innerText()).includes(en ? "No active endpoints. Stop acknowledged" : "无待运行入口，已确认停止"));
    assert.ok((await tip.innerText()).includes(en ? "Desired revision" : "期望版本"));
    await page.keyboard.press("Escape");
    assert.equal(
      await page.getByText("Private Bob server", { exact: true }).count(),
      0,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          "machine-inventory-" + lang + ".png",
        ),
        fullPage: true,
      });
    if (
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      )
    )
      t.diagnostic(
        await page.evaluate(() =>
          JSON.stringify(
            [...document.querySelectorAll("*")]
              .filter((el) => el.getBoundingClientRect().right > innerWidth)
              .slice(-10)
              .map((el) => ({
                tag: el.tagName,
                cls: el.className,
                width: el.getBoundingClientRect().width,
              })),
          ),
        ),
      );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      true,
    );
    await page
      .getByRole("button", {
        name: en ? "Monitor Travel server" : "查看 Travel server 的监控",
        exact: true,
      })
      .click();
    assert(page.url().includes("monitor=" + id));
    const monitor = page.getByRole("region", {
      name: en ? "Monitor a server" : "查看服务器监控",
      exact: true,
    });
    await monitor.locator("h2:focus").first().waitFor();
    const headingVisible = await monitor.locator("h2:focus").first().evaluate((heading: HTMLElement) => {
      const { top, bottom } = heading.getBoundingClientRect();
      return top >= 0 && bottom <= window.innerHeight;
    });
    assert.ok(headingVisible, "opening a row monitor brings its focused heading into view");
    await monitor
      .getByRole("heading", { name: "Travel server", exact: true })
      .waitFor();
    await monitor
      .getByRole("button", {
        name: en ? "Choose server" : "选择服务器",
        exact: true,
      })
      .click();
    const picker = page.getByRole("dialog");
    await picker
      .getByRole("button", { name: "Travel server", exact: true })
      .waitFor();
    assert.equal(
      await picker.getByText("Private Bob server", { exact: true }).count(),
      0,
    );
    await picker
      .getByRole("button", { name: "Travel server", exact: true })
      .click();
    const fleet=page.getByRole('region',{name:en?'Server overview':'服务器概览',exact:true});
    await fleet.getByText(en?'Control connected: 1':'控制已连接：1',{exact:true}).waitFor();
    const search = page.getByLabel(
      en ? "Search server names" : "搜索服务器名称",
      { exact: true },
    );
    await search.fill("Missing server");
    await page
      .getByRole("button", { name: en ? "Search" : "搜索", exact: true })
      .click();
    await page
      .getByRole("heading", {
        name: en ? "No matching servers" : "没有匹配的服务器",
        exact: true,
      })
      .waitFor();
    assert(page.url().includes("q=Missing"));
    await fleet.getByText(en?'Control connected: 1':'控制已连接：1',{exact:true}).waitFor();
    await page.reload();
    await page
      .getByRole("heading", {
        name: en ? "No matching servers" : "没有匹配的服务器",
        exact: true,
      })
      .waitFor();
    await search.fill("all");
    await page
      .getByRole("button", { name: en ? "Search" : "搜索", exact: true })
      .click();
    assert(page.url().includes("q=all"));
    await search.fill("Travel");
    await page
      .getByRole("button", { name: en ? "Search" : "搜索", exact: true })
      .click();
    await page
      .getByRole("combobox", {
        name: en ? "Control connection" : "控制连接",
        exact: true,
      })
      .click();
    await page
      .getByRole("option", { name: en ? "Connected" : "已连接", exact: true })
      .click();
    t.diagnostic(
      "Filter URL: " + page.url() + "; input=" + (await search.inputValue()),
    );
    await page.getByRole("link", { name: count, exact: true }).waitFor();
    assert(page.url().includes("connection=connected"));
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          "machine-filters-" + lang + ".png",
        ),
        fullPage: true,
      });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page
      .getByRole("button", {
        name: en ? "Clear filters" : "清除筛选",
        exact: true,
      })
      .click();
    await monitor.getByRole('tab',{name:en?'System resources':'主机资源',exact:true}).click();
    await monitor.locator('.recharts-surface').first().waitFor();
    await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur();window.scrollTo({top:0,behavior:'instant'});});
    if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,'machine-list-monitor-'+lang+'.png'),fullPage:true});
    await monitor.getByRole('tab',{name:en?'Traffic':'流量',exact:true}).click();
    assert(!page.url().includes("q="));
    assert(page.url().includes("monitor=" + id));
    await monitor
      .getByRole("heading", { name: "Travel server", exact: true })
      .waitFor();
    await page.getByRole("link", { name: count, exact: true }).click();
    await page
      .getByRole("tab", { name: en ? "Proxy endpoints" : "代理入口", exact: true })
      .waitFor();
    assert(page.url().endsWith("?tab=nodes"));
    await page.goto(origin + "/#/machines");
    await page.route(origin + "/api/v1/machines", (route: any) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "internal_error", message: "Unavailable" },
        }),
      }),
    );
    await page
      .getByRole("button", { name: en ? "Refresh list" : "刷新列表", exact: true })
      .click();
    await page.getByRole("alert").filter({hasText: en ? "The action could not be completed. Please try again." : "操作未完成，请稍后重试。"}).waitFor();
    await page.getByText(en ? /Showing data from the last successful update/ : /正在显示上次成功更新/).waitFor();
    assert.equal(await page.getByRole("button",{name:"Travel server",exact:true}).count(),1);
    assert.equal(await page.locator('.server-inventory [data-variant="success"]').count(), 0);
    if(process.env.PALSPROXY_SCREENSHOT_DIR) await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,"machine-cached-"+lang+".png"),fullPage:true});
    await page.unroute(origin + "/api/v1/machines");
    await page.route(origin + "/api/v1/machines", (route:any)=>route.fulfill({
      status:403,json:{error:{code:"forbidden",message:"Forbidden"}}
    }));
    await page.getByRole("button",{name:en?"Refresh list":"刷新列表",exact:true}).click();
    await page.getByRole("button",{name:"Travel server",exact:true}).waitFor({state:"hidden"});
    await page.unroute(origin + "/api/v1/machines");
    await page
      .getByRole("button", { name: en ? "Refresh list" : "刷新列表", exact: true })
      .click();
    await page.getByRole("link", { name: count, exact: true }).waitFor();
    await page.goto(origin + "/#/machines?cursor=" + id);
    await page.reload();
    assert.equal(
      await page
        .getByRole("button", { name: "Travel server", exact: true })
        .count(),
      0,
    );
    await page.goto(origin + "/#/machines");
    await page.getByRole("link", { name: count, exact: true }).waitFor();
    await page.route(origin+'/api/v1/machines/summary',(route:any)=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'internal_error',message:'Unavailable'}})}));
    await fleet.getByRole('button',{name:en?'Refresh overview':'刷新概览',exact:true}).click();
    await fleet.getByRole('alert').waitFor();
    assert.equal(await fleet.locator('dl').count(),0);
    await page.unroute(origin+'/api/v1/machines/summary');
    await fleet.getByRole('button',{name:en?'Refresh overview':'刷新概览',exact:true}).click();
    await fleet.getByText(en?'Control connected: 1':'控制已连接：1',{exact:true}).waitFor();
    await page.clock.setFixedTime(new Date(Date.now() + 120000));
    await page
      .getByRole("table")
      .getByText(en ? "Heartbeat overdue" : "心跳超时", { exact: true })
      .waitFor();
    assert.equal(await report.count(), 0);
    await fleet.getByText(en?'Observation expired; refresh to update':'观测已过期，请刷新',{exact:true}).first().waitFor();
    assert.equal(await fleet.getByText(en?'Control connected: 1':'控制已连接：1',{exact:true}).count(),0);
    await context.close();
  }
});
