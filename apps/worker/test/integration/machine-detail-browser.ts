import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { sharedManagedSource } from "../fixtures/managed-record.ts";
import { digest } from "../../src/services/setup.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
test("server tasks have stable deep links, scoped events, records in settings and responsive layout", async (t) => {
  const origin = "http://127.0.0.1:18888",
    f = await circleFixture(t, { runtime: true, origin, databaseBudget: "{}" });
  const m = { id: await sharedManagedSource(f) };
  await f.request("/machines", "alice", "POST", { name: "Other server" });
  const token = "pm_" + "e".repeat(64),
    boot = crypto.randomUUID();
  await f.db
    .prepare(
      "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
    )
    .bind(crypto.randomUUID(), m.id, await digest(token))
    .run();
  for (let i = 0; i < 4; i++) {
    const response = await f.request(
      "/agent/heartbeat",
      "unknown",
      "POST",
      {
        boot_id: boot,
        sequence: i + 1,
        sampled_at: new Date(Date.now() - 60000 + i * 10000).toISOString(),
        agent_version: "test",
        applied_revision: 1,
        core_state: "running",
        resources: {
          scope: "system_visible",
          cpu: { percent: 20 + i * 10, interval_ms: 10000 },
          memory: null,
        },
      },
      { Authorization: "Bearer " + token },
    );
    assert.equal(response.status, 200);
  }
  const node=(await(await f.request('/machines/'+m.id+'/nodes','alice')).json()).items[0];
  const usageReport={batch_id:'overview-usage',node_id:node.node_id,revision:node.revision,epoch:'overview',sampled_at:new Date().toISOString(),members:node.member_ids.map((member_id:string,index:number)=>({member_id,upload_bytes:index===0?'1048576':'0',download_bytes:index===0?'2097152':'0'}))};
  for(let i=0;i<2;i++) assert.equal((await f.request('/agent/usage','unknown','POST',usageReport,{Authorization:'Bearer '+token})).status,200);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  {
    const context=await spaContext(browser,f,origin,"zh-CN");
    const page=await context.newPage();
    await page.clock.install();
    const endpoint=origin+"/api/v1/machines/"+m.id;
    const snapshot=await (await f.request("/machines/"+m.id,"alice")).json();
    let mode: "fresh" | "aging" | "blocked" = "fresh";
    let reads=0;
    let release!: () => void;
    const blocked = new Promise<void>(resolve => {release=resolve});
    page.on("request",(request:any)=>{if(request.url()===endpoint) reads++});
    await page.route(endpoint,async (route:any)=>{
      if(mode==="blocked") {
        await blocked;
        return route.abort("failed");
      }
      const age = mode==="aging" ? 85_000 : 1_000;
      const stamp=new Date(await page.evaluate(()=>Date.now())-age).toISOString();
      await route.fulfill({json:{...snapshot,last_received_at:stamp,heartbeat:{...snapshot.heartbeat,sampled_at:stamp}}});
    });
    await page.goto(origin+"/#/machines/"+m.id);
    const connected=page.getByText("已连接",{exact:true}).first();
    await connected.waitFor();
    for(let i=0;i<7;i++){
      const polled=page.waitForResponse(endpoint,{timeout:8000});
      await page.clock.fastForward(16_000);
      await polled;
      await page.clock.runFor(500);
    }
    await connected.waitFor();
    mode="aging";
    const focused=page.waitForResponse(endpoint,{timeout:8000});
    await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange",{bubbles:true})));
    await focused;
    await page.clock.runFor(500);
    mode="blocked";
    const before=reads;
    const confirmation=page.waitForRequest(endpoint,{timeout:5000});
    await page.clock.fastForward(6500);
    await page.getByText("正在更新",{exact:true}).first().waitFor({timeout:5000});
    await confirmation;
    assert.equal(reads,before+1,"confirm once before the next regular poll");
    const stale = page.getByText(/^(心跳超时|上报已过期)$/);
    assert.equal(await stale.count(),0);
    if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,"heartbeat-checking.png")});
    release();
    await page.getByText("状态更新失败",{exact:true}).first().waitFor({timeout:5000});
    assert.equal(await stale.count(),0);
    if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,"heartbeat-failed.png")});
    mode="fresh";
    await page.clock.fastForward(16_000);
    await connected.waitFor({timeout:5000});
    assert.equal(await stale.count(),0);
    await context.close();
  }
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    const labels = en
      ? ["Overview", "Proxy endpoints", "Usage", "Activity", "Server settings"]
      : ["运行概览", "代理入口", "使用情况", "操作记录", "服务器设置"];
    for (const [index, tab] of [
      "overview",
      "nodes",
      "usage",
      "events",
      "settings",
    ].entries()) {
      await page.goto(origin + `/#/machines/${m.id}?tab=${tab}`);
      const active = page.getByRole("tab", {
        name: labels[index],
        exact: true,
      });
      await active.waitFor();
      assert.equal(await active.getAttribute("data-state"), "active");
      const recordAction = page.getByRole("button", { name: en ? "Edit record" : "编辑记录", exact: true });
      if (tab === "nodes") {
        await page.getByRole("link", { name: en ? "View endpoint" : "查看入口", exact: true }).first().waitFor();
        await page.getByRole("button", { name: en ? "Add proxy endpoint" : "新增代理入口", exact: true }).waitFor();
      }
      if(tab==="usage"){
        await page.getByRole("heading",{name:en?"Traffic by member":"成员流量"}).waitFor();
        await page.getByRole("cell",{name:"3 MiB",exact:true}).first().waitFor();
      }
      if (tab === "settings") await recordAction.waitFor();
      else assert.equal(await recordAction.count(), 0);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        true,
      );
      if (tab === "overview") {
        const received=page.getByRole('region',{name:en?'Received usage':'已收到的用量',exact:true});
        await received.getByText('3 MiB',{exact:true}).first().waitFor();
        assert.equal(await received.getByText('3 MiB',{exact:true}).count(),2);
        const summaryPath=origin+'/api/v1/machines/'+m.id+'/usage-summary';
        await page.route(summaryPath,(route:any)=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'internal_error',message:'Unavailable'}})}));
        await received.getByRole('button',{name:en?'Refresh':'刷新',exact:true}).click();
        await received.getByRole('alert').waitFor();
        assert.equal(await received.getByText('3 MiB',{exact:true}).count(),0);
        await page.unroute(summaryPath);
        await received.getByRole('button',{name:en?'Refresh':'刷新',exact:true}).click();
        await received.getByText('3 MiB',{exact:true}).first().waitFor();
        const attention = page.getByRole("region", {
          name: en ? "Needs attention" : "需要关注",
          exact: true,
        });
        await attention
          .getByText(
            en
              ? "No current certificate observation. Open connection details."
              : "没有当前证书上报，请查看连接详情。",
            { exact: true },
          )
          .waitFor();
        const target = await attention
          .getByRole("link")
          .first()
          .getAttribute("href");
        assert(
          target?.includes("/nodes/") && target.endsWith("?tab=connection"),
        );
        await attention.getByRole("link").first().click();
        await page
          .getByRole("tab", {
            name: en ? "Connection & certificate" : "连接与证书",
            exact: true,
          })
          .waitFor();
        assert(page.url().endsWith("?tab=connection"));
        await page.goto(origin + `/#/machines/${m.id}?tab=overview`);
        const certPath = origin + "/api/v1/machines/" + m.id + "/certificates";
        await page.route(certPath, (route: any) =>
          route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              error: { code: "internal_error", message: "Unavailable" },
            }),
          }),
        );
        await attention
          .getByRole("button", { name: en ? "Refresh issues" : "刷新待处理事项", exact: true })
          .click();
        await attention.getByRole("alert").waitFor();
        assert.equal(await attention.getByRole("link").count(), 0);
        assert.equal(
          await attention
            .getByText(
              en
                ? "No issues found in the available reports. This does not confirm end-to-end availability."
                : "现有上报中未发现待处理问题，不代表端到端连接已验证。",
              { exact: true },
            )
            .count(),
          0,
        );
        await page.unroute(certPath);
        await attention
          .getByRole("button", { name: en ? "Refresh issues" : "刷新待处理事项", exact: true })
          .click();
        await attention.getByRole("link").first().waitFor();
        const region = page.getByRole("region", {
          name: en ? "Endpoint overview" : "入口概况",
          exact: true,
        });
        await region.getByText("Travel node", { exact: true }).waitFor();
        for (const label of en
          ? ["Online members", "System resources", "Traffic"]
          : ["在线成员", "主机资源", "流量"]) {
          await page.getByRole("tab", { name: label, exact: true }).click();
          if (label === "System resources" || label === "主机资源") {
            await page
              .getByRole("button", {
                name: en ? "Sample data" : "采样数据表",
                exact: true,
              })
              .click();
            await page.getByRole("table").waitFor();
            await page.evaluate(() =>
              window.scrollTo({ top: 0, behavior: "instant" }),
            );
            if (process.env.PALSPROXY_SCREENSHOT_DIR)
              await page.screenshot({
                path: resolve(
                  process.env.PALSPROXY_SCREENSHOT_DIR,
                  `machine-detail-chart-${lang}.png`,
                ),
                fullPage: true,
                animations: "disabled",
              });
          }
        }
      }
      if (tab === "events") {
        await page
          .getByText(en ? "Server added" : "接入服务器", { exact: true })
          .waitFor();
        assert.equal(
          await page.getByText("Other server", { exact: true }).count(),
          0,
        );
        assert.equal(
          await page
            .getByRole("button", {
              name: en ? "Only this object" : "只看此对象",
              exact: true,
            })
            .count(),
          0,
        );
      }
      await page.evaluate(() =>
        window.scrollTo({ top: 0, behavior: "instant" }),
      );
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `machine-detail-${tab}-${lang}.png`,
          ),
          fullPage: true,
          animations: "disabled",
        });
    }
    for (const [legacy, target] of [
      ["connection", 1],
      ["domains", 1],
      ["monitoring", 0],
    ] as const) {
      await page.goto(origin + `/#/machines/${m.id}?tab=${legacy}`);
      await page.reload();
      const active = page.getByRole("tab", {
        name: labels[target],
        exact: true,
      });
      await active.waitFor();
      assert.equal(await active.getAttribute("data-state"), "active");
    }
    // Time passing without a new report must invalidate the visible state.
    await page.clock.setFixedTime(new Date(Date.now() + 120000));
    await page
      .getByText(en ? "Heartbeat overdue" : "心跳超时", { exact: true })
      .first()
      .waitFor();
    assert.equal(
      await page
        .getByText(en ? "Connected" : "已连接", { exact: true })
        .count(),
      0,
    );
    const attention = page.getByRole("region", {
      name: en ? "Needs attention" : "需要关注",
      exact: true,
    });
    await attention
      .getByText(
        en
          ? "No fresh report. Check the Agent and its connection to the panel."
          : "没有新鲜上报，请检查 Agent 及其到面板的连接。",
        { exact: true },
      )
      .waitFor();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          "machine-offline-" + lang + ".png",
        ),
        fullPage: true,
        animations: "disabled",
      });
    await attention.getByRole("link").first().click();
    assert(page.url().includes("setup=1"));
    await page
      .getByRole("heading", {
        name: en ? "Prepare the Agent" : "准备 Agent",
        exact: true,
      })
      .waitFor();
    await context.close();
  }
});

test("server settings reset pairing and confirm deletion on desktop and mobile", async (t) => {
  const origin = "https://127.0.0.1:18888",
    f = await circleFixture(t, { runtime: true, origin });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      id = await sharedManagedSource(f);
    const context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(9000);
    await page.goto(origin + `/#/machines/${id}?tab=settings`);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await button(en ? "Pair again" : "重新配对").click();
    await button(en ? "Confirm pairing reset" : "确认重新配对").click();
    await page
      .getByRole("dialog")
      .getByText(/^(Connect |接入).*Travel server/)
      .first()
      .waitFor();
    await page.keyboard.press("Escape");
    await button(en ? "Delete server" : "删除服务器").click();
    const confirm = button(en ? "Confirm deletion" : "确认删除");
    const ack = page.getByRole("checkbox");
    await ack.waitFor();
    const dialog = page.getByRole("dialog");
    if (await dialog.locator("code").count())
      assert(
        (await dialog.locator("code").innerText()).includes(
          "uninstall '" + id + "'",
        ),
      );
    assert(
      await dialog.evaluate(
        (el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1,
      ),
    );
    assert(await confirm.isDisabled());
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          "delete-" + lang + ".png",
        ),
      });
    await ack.click();
    await confirm.click();
    await page.waitForURL("**/#/machines");
    assert.equal(
      (await f.request("/machines/" + id, "alice", "GET")).status,
      404,
    );
    await context.close();
  }
});
