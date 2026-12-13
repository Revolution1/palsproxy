import {activateWithKeyboard,assertAuditSurface} from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("restore confirmation cancels safely, rejects stale previews and recovers a lost response without restoring twice", async (t) => {
  const origin = "http://127.0.0.1:18875",
    f = await circleFixture(t, { runtime: true, origin });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Shared input",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          password: "synthetic",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      input = {
        name: "Travel configuration",
        target: "clash-meta",
        inputs: [
          { source_id: source.id, required: true, selector: { mode: "all" } },
        ],
      };
    const sub = await (
        await f.request("/subscriptions", "alice", "POST", input)
      ).json(),
      path = `/subscriptions/${sub.id}`;
    assert.equal(
      (
        await f.request(
          path,
          "alice",
          "PUT",
          { ...input, name: "Daily configuration" },
          { "If-Match": '"1"' },
        )
      ).status,
      200,
    );
    const before = await (await f.request(path, "alice")).json(),
      link = await (await f.request(path + "/link", "alice")).json();
    const context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(10000);
    let previewRequests=0;
    page.on("request",(request:any)=>{if(request.url().endsWith("/restore-preview"))previewRequests++;});
    await page.goto(origin + `/#/subscriptions/${sub.id}?tab=history`);
    await activateWithKeyboard(page
      .getByRole("button", {
        name: en ? "Compare configuration" : "对比配置",
        exact: true,
      })
      .nth(1));
    const drawer = page.getByRole("dialog"),
      open = drawer.getByRole("button", {
        name: en ? "Restore this configuration" : "恢复这份配置",
        exact: true,
      });
    await activateWithKeyboard(open);
    let confirmation = page.getByRole("alertdialog");
    await activateWithKeyboard(confirmation
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true }));
    assert.deepEqual(await (await f.request(path, "alice")).json(), before);
    await f.db
      .prepare("UPDATE sources SET revision=revision+1 WHERE id=?")
      .bind(source.id)
      .run();
    await activateWithKeyboard(open);
    await activateWithKeyboard(confirmation
      .getByRole("button", {
        name: en ? "Restore this configuration" : "恢复这份配置",
        exact: true,
      }));
    await confirmation.getByRole("alert").waitFor();
    assert.equal(
      await confirmation
        .getByRole("button", {
          name: en ? "Restore this configuration" : "恢复这份配置",
          exact: true,
        })
        .isDisabled(),
      true,
    );
    assert.deepEqual(await (await f.request(path, "alice")).json(), before);
    await activateWithKeyboard(confirmation
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true }));
    await activateWithKeyboard(drawer
      .getByRole("button", {
        name: en ? "Refresh comparison" : "刷新对比",
        exact: true,
      }));
    await activateWithKeyboard(open);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `history-restore-confirm-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    const keys: string[] = [];
    await page.route("**/restore", async (route: any) => {
      keys.push(route.request().headers()["idempotency-key"]);
      if (keys.length === 1) {
        const req = route.request();
        const response = await f.dispatch(req.url(), {
          method: req.method(),
          headers: await req.allHeaders(),
          body: req.postData(),
        });
        assert.equal(response.status, 200);
        await route.abort("failed");
      } else await route.fallback();
    });
    await activateWithKeyboard(confirmation
      .getByRole("button", {
        name: en ? "Restore this configuration" : "恢复这份配置",
        exact: true,
      }));
    await confirmation
      .getByText(en ? /The result could not be confirmed/ : /尚未确认操作结果/)
      .waitFor();
    const previewCount=previewRequests;
    const historyURL=origin+'/api/v1'+path+'/history';
    await page.route(historyURL,(route:any)=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({request_id:crypto.randomUUID(),error:{code:'storage_unavailable',message:'Unavailable',retryable:true,next_action:'retry'}})}));
    await context.setOffline(true);await page.waitForFunction(()=>!navigator.onLine);
    const failedRead=page.waitForResponse((response:any)=>response.url()===historyURL&&response.status()===503);
    await context.setOffline(false);await failedRead;
    await confirmation.getByText(en ? /The result could not be confirmed/ : /尚未确认操作结果/).waitFor();
    assert.equal(previewRequests,previewCount,'reconnect replaced the unconfirmed restore preview');
    assert.equal(keys.length,1,'reconnect submitted another restore');

    await activateWithKeyboard(confirmation
      .getByRole("button", {
        name: en ? "Check restore result" : "核对恢复结果",
        exact: true,
      }));
    await confirmation.waitFor({ state: "hidden" });
    await drawer
      .getByText(en ? "Restore completed · revision 3" : "恢复完成 · 修订 3", {
        exact: true,
      })
      .waitFor();
    assert.equal(keys.length, 2);
    assert.equal(keys[0], keys[1]);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `history-restore-success-${lang}.png`,
        ),
        fullPage: false,
        animations: "disabled",
      });
    await activateWithKeyboard(drawer
      .getByRole("button", { name: en ? "Close" : "关闭", exact: true }));
    const historyRegion=page.getByRole('region',{name:en?'Update history':'更新记录',exact:true});
    await page.waitForFunction((element:HTMLElement)=>document.activeElement===element,await historyRegion.elementHandle());
    await page.unroute(historyURL);
    await activateWithKeyboard(historyRegion.getByRole('button',{name:en?'Check again':'重新检查',exact:true}));

    await page
      .getByRole("heading", { name: "Travel configuration", exact: true })
      .waitFor();
    await page
      .getByText(en ? "Configuration restored" : "恢复配置", { exact: true })
      .waitFor();
    const after = await (await f.request(path, "alice")).json();
    assert.equal(after.revision, 3);
    assert.equal(after.name, input.name);
    assert.equal(
      (await (await f.request(path + "/link", "alice")).json()).url,
      link.url,
    );
    const history = await (await f.request(path + "/history", "alice")).json();
    assert.equal(history.items.length, 3);
    assert.equal(history.items[0].action, "restored");
    assert.equal(
      await f.db
        .prepare("SELECT count(*) AS n FROM source_ip_issues")
        .first("n"),
      0,
    );

    await activateWithKeyboard(page.getByRole('button',{name:en?'Compare configuration':'对比配置',exact:true}).last());
    await page.getByRole('dialog').getByRole('button',{name:en?'Restore this configuration':'恢复这份配置',exact:true}).waitFor();
    await page.route(historyURL,(route:any)=>route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({request_id:crypto.randomUUID(),error:{code:'forbidden',message:'Unavailable',retryable:false,next_action:'request_access'}})}));
    await context.setOffline(true);await page.waitForFunction(()=>!navigator.onLine);
    const deniedRead=page.waitForResponse((response:any)=>response.url()===historyURL&&response.status()===403);
    await context.setOffline(false);await deniedRead;
    await page.getByRole('dialog').waitFor({state:'hidden'});
    await page.unroute(historyURL);
    await activateWithKeyboard(historyRegion.getByRole('button',{name:en?'Check again':'重新检查',exact:true}));
    await page.getByRole('button',{name:en?'Compare configuration':'对比配置',exact:true}).last().waitFor();
    assert.equal(await page.getByRole('dialog').count(),0,'authorization recovery reopened a stale preview');
    assert.equal((await(await f.request(path,'alice')).json()).revision,3);
    await page.clock.install();
    await activateWithKeyboard(page
      .getByRole("button", {
        name: en ? "Compare configuration" : "对比配置",
        exact: true,
      })
      .last());
    const expireButton = page
      .getByRole("dialog")
      .getByRole("button", {
        name: en ? "Restore this configuration" : "恢复这份配置",
        exact: true,
      });
    await expireButton.waitFor();
    await page.clock.fastForward(301000);
    assert.equal(await expireButton.isDisabled(), true);
    await assertAuditSurface(page);await context.close();
  }
});
