import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { diagnosticPageSchema, logQueryHeader } from "@palsproxy/contracts";
import { pendingDiagnostics } from "../../src/services/agent-diagnostics.ts";
import { setTimeout as delay } from "node:timers/promises";
import { circleFixture } from "../fixtures/circle.ts";
import { sharedManagedSource } from "../fixtures/managed-record.ts";
import { digest } from "../../src/services/setup.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
test("server tasks have stable deep links, scoped events, records in settings and responsive layout", async (t) => {
  const origin = "https://127.0.0.1:18888",
    f = await circleFixture(t, { runtime: true, backgroundRuntime: true, bundledAgentVersion:"0.1.0-rc.5", origin, databaseBudget: "{}" });
  const m = { id: await sharedManagedSource(f) };
  await f.request("/machines", "alice", "POST", { name: "Other server" });
  const token = "pm_" + "e".repeat(64),
    boot = crypto.randomUUID();
  const at = Math.floor(Date.now() / 1000);
  const logs = [
    { at: at - 180, code: "managed_started" },
    { at: at - 179, code: "certificate_idle" },
    { at: at - 178, code: "listeners_started", revision: 1 },
    { at: at - 118, code: "sync_retry", status: 503 },
    { at: at - 108, code: "update_installed" },
    { at: at - 58, code: "sync_ok", revision: 1 },
  ];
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
        agent_version: "0.1.0-rc.4",
        last_update: { at: at - 108, code: "update_installed", version: "0.1.0-rc.3" },
        auto_update: true,
        applied_revision: 1,
        core_state: "running",
        logs,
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
      ? ["Overview", "Monitoring", "Proxy endpoints", "Member usage", "Agent logs", "Activity", "Server settings"]
      : ["运行概览", "运行监控", "代理入口", "成员用量", "Agent 日志", "操作记录", "服务器设置"];
    for (const [index, tab] of [
      "overview",
      "monitoring",
      "nodes",
      "usage",
      "logs",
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
      if (tab === "logs") {
        await page.reload();
        const panel = page.getByRole("region", { name: en ? "Recent runtime logs" : "最近运行日志" });
        await panel.getByText("HTTP 503").waitFor();
        await panel.getByText(en ? "Auto-update enabled" : "自动更新已开启").waitFor();
        await panel.getByText(en ? "Last update" : "最近更新", { exact:true }).waitFor();
        await panel.getByText(en ? "New Agent passed runtime checks" : "新版 Agent 已通过运行检查").first().waitFor();
        if (process.env.PALSPROXY_TEST_BUNDLED_AGENT !== "0") {
          const manifest = await page.evaluate(async () => (await fetch("/downloads/agent/release.json")).json());
          const target = panel.getByText(en ? "Site target version" : "本站目标版本", {exact:true});
          await target.locator("..").getByText(manifest.version, {exact:true}).waitFor();
        }
        const rows = panel.getByRole("listitem");
        assert.equal(await rows.count(), logs.length);
        assert.match(await rows.first().innerText(), en ? /No reload needed/ : /无需重新加载/);
        const endpoint = origin + "/api/v1/machines/" + m.id;
        const snapshot = await (await f.request("/machines/" + m.id, "alice")).json();
        const local = page.getByRole("region", { name: en ? "Local diagnostics" : "本地详细日志" });
        const query = local.getByRole("button", { name: en ? "Query logs" : "查询日志" });
        await query.waitFor();
        assert.equal(await pendingDiagnostics(f.env,m.id,boot),undefined);
        await local.getByRole("combobox",{name:en?"Event type":"事件类型"}).click();
        await page.getByRole("option",{name:en?"Problems only":"仅异常"}).click();
        if(en){
          await query.click();
          await local.getByRole("alert").filter({hasText:/Live logs are unavailable/}).waitFor();
          if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,"agent-retry-"+lang+".png"),animations:"disabled",fullPage:true});
        } else if(process.env.PALSPROXY_TEST_BUNDLED_AGENT!=="0"){
          await panel.getByText(/本站逐台升级/).waitFor();
        }
        const receipt=page.waitForResponse(endpoint+"/diagnostics",{timeout:10000});
        if(en) await local.getByRole("button",{name:"Wait for Agent"}).click();
        else await query.click();
        await local.getByRole("status").waitFor();
        const auth={Authorization:"Bearer "+ token};
        const heartbeat={...snapshot.heartbeat,sequence:snapshot.heartbeat.sequence+1,sampled_at:new Date().toISOString()};
        const receive=()=>f.request("/agent/exchange","unknown","POST",{heartbeat},{...auth,[logQueryHeader]:"1"});
        let exchange=await receive();
        for(let i=0;i<5 && !exchange.headers.get(logQueryHeader);i++){
          await delay(150);
          heartbeat.sequence++;
          heartbeat.sampled_at=new Date().toISOString();
          exchange=await receive();
        }
        assert.equal(exchange.status,200);
        const applied=(await exchange.json()).configuration.revision;
        const task=JSON.parse(exchange.headers.get(logQueryHeader)??"null");
        assert.equal(task?.filter,"problems");
        assert.equal(task.until-task.from,3600);
        const answer=(id:string,items:unknown[],next:unknown)=>f.request("/agent/diagnostics","unknown","POST",{
          boot_id:boot,id,page:diagnosticPageSchema.parse({items,next,unavailable:false})
        },auth);
        const more=answer(task.id,[
          {id:4,at:at-10,code:"sync_retry",reason:"interrupted",count:1},
          {id:3,at:at-11,code:"outbound_failed",reason:"timeout",node_id:node.node_id,protocol:"trojan",count:1},
          {id:2,at:at-15,code:"handshake_failed",node_id:node.node_id,protocol:"trojan",count:1}
        ],{id:2,at:at-15});
        const result=await receipt;
        const content=await result.json();
        assert.equal(result.status(),200,content.error?.code);
        assert.equal(content.items.length,3);
        await local.getByText(en?"Transfer interrupted":"传输中断").waitFor({timeout:4000});
        assert.equal(await local.getByRole("listitem").count(),3);
        assert.ok((await local.getByRole("link").first().getAttribute("href")).includes("/nodes/"+node.node_id));
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,"agent-local-"+lang+".png"),animations:"disabled",fullPage:true});
        await local.getByRole("button",{name:en?"View older logs":"查看更早的日志"}).click();
        if(en) await local.getByRole("button",{name:"Wait for Agent"}).click();
        const next=(await (await more).json()).next;
        assert.deepEqual(next.before,{id:2,at:at-15});
        const last=answer(next.id,[],null);
        await local.getByText(en?/No matching events/:/没有符合条件/).waitFor();
        assert.equal((await last).status,200);
        // The first exchange reconciles the shared audience. Report the revision
        // a managed Agent would apply before checking the next language.
        assert.equal((await f.request("/agent/heartbeat","unknown","POST",{
          ...heartbeat,agent_version:"0.1.0-rc.5",sequence:heartbeat.sequence+1,sampled_at:new Date().toISOString(),applied_revision:applied,
        },auth)).status,200);
        await local.getByRole("combobox").first().click();
        await page.getByRole("option",{name:en?"Custom range":"自定义时段"}).click();
        await local.getByLabel(en?"Start time":"开始时间").fill("2026-12-17T02:00");
        await local.getByLabel(en?"End time":"结束时间").fill("2026-12-19T03:00");
        await query.click();
        await local.getByRole("alert").waitFor();
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        const refresh = page.getByRole("button", { name: en ? "Refresh status" : "刷新状态", exact: true });
        if (process.env.PALSPROXY_TEST_BUNDLED_AGENT !== "0") {
          await page.route(endpoint, (route: any) => route.fulfill({
            json: {
              ...snapshot,
              heartbeat: {
                ...snapshot.heartbeat,
                agent_version: "0.1.0-rc.2",
                last_update: { ...snapshot.heartbeat.last_update, version: "0.1.0-rc.2" },
              },
            },
          }));
          await refresh.click();
          await panel.getByRole("button", { name: en ? "Copy migration command" : "复制迁移命令" }).waitFor();
          const migration = await panel.getByText(/^curl -fsS /).innerText();
          assert.ok(migration.includes(`'${origin}' '${m.id}' enable-updates`));
          assert.doesNotMatch(migration, /p[em]_[0-9a-f]{64}/);
          if (process.env.PALSPROXY_SCREENSHOT_DIR)
            await page.screenshot({
              fullPage: true,
              path: resolve(process.env.PALSPROXY_SCREENSHOT_DIR, `agent-migration-${lang}.png`),
              animations: "disabled",
            });
          await page.unroute(endpoint);
        }
        await page.route(endpoint, (route: any) => route.fulfill({
          json: { ...snapshot, heartbeat: { ...snapshot.heartbeat, logs: undefined, auto_update: undefined, last_update: undefined } },
        }));
        await refresh.click();
        await panel.getByText(en ? /no logs/ : /未包含日志/).waitFor();
        assert.equal(await rows.count(), 0);
        if (process.env.PALSPROXY_TEST_BUNDLED_AGENT !== "0") {
          const cmd = await panel.locator("code").innerText();
          assert.ok(cmd.includes(`'${origin}' '${m.id}' enable-updates`));
          assert.doesNotMatch(cmd, /p[em]_[0-9a-f]{64}/);
        }
        await page.unroute(endpoint);
        await refresh.click();
        await panel.getByText("HTTP 503").waitFor();
        assert.equal(await panel.getByText(/enable-updates/).count(), 0);
      }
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
        assert.equal(await page.locator(".machine-monitoring").count(),0);
      }
      if (tab==="monitoring") {
        for (const label of en
          ? ["Online members", "System resources", "Traffic"]
          : ["在线成员", "主机资源", "流量"]) {
          await page.getByRole("tab", { name: label, exact: true }).click();
          if(label==="Traffic" || label==="流量") {
            await page.getByText(en?"First sample received. The next valid sample will provide an average rate.":"已收到首次采样，下一次有效采样后可计算平均速率。",{exact:true}).waitFor();
            assert.equal(await page.locator(".recharts-surface").count(),0);
          }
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
      ["connection", 2],
      ["domains", 2],
      ["monitoring", 1],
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
    await page.getByRole("tab", {name:labels[0],exact:true}).click();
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
    if (process.env.PALSPROXY_TEST_BUNDLED_AGENT !== "0") {
      await page.getByText(`systemctl status palsproxy-agent-${m.id}.service`, { exact: true }).waitFor();
    } else {
      await page.getByRole("heading", {
        name: en ? "Prepare the Agent" : "准备 Agent",
        exact: true,
      }).waitFor();
    }
    await page.goto(origin + `/#/machines/${m.id}?tab=logs`);
    await page.getByText(en ? /Newer events may be missing/ : /可能缺少后续事件/).waitFor();
    await page.getByText("HTTP 503").waitFor();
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
