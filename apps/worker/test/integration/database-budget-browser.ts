import test from "node:test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("database budget shows real pool counts and circuit state in both languages and widths", async (t) => {
  const origin = "http://127.0.0.1:18938";
  const f = await circleFixture(t, {
    runtime: true,
    origin,
    resourceProfile: "free",
    databaseBudget: "{}",
  });
  const namespace = f.env.DATABASE_BUDGET!,
    stub = namespace.get(namespace.idFromName("database-budget"));
  const id = crypto.randomUUID();
  const call = (body: unknown) =>
    stub.fetch("https://database-budget.internal/budget", {
      method: "POST",
      body: JSON.stringify(body),
    });
  assert.equal(
    (await call({ action: "reserve", id, pool: "ordinary" })).status,
    200,
  );
  assert.equal(
    (await call({ action: "settle", id, actual: 1100, uncertain: false }))
      .status,
    204,
  );
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang, "owner"),
      page = await context.newPage();
    page.setDefaultTimeout(20000);
    const errors: string[] = [];
    page.on("pageerror", (error: Error) => errors.push(error.message));
    await page.goto(origin + "/#/admin/limits");
    const section = page.getByRole("region", {
      name: en ? "Database write protection" : "数据库写入保护",
      exact: true,
    });
    await section
      .getByText(en ? "Admission protection enabled" : "已启用准入保护", {
        exact: true,
      })
      .waitFor();
    assert.match(await section.innerText(), en ? /1,100/ : /1,100/);
    assert.match(
      await section.getByRole("alert").innerText(),
      en ? /exceeded its cost estimate/ : /超出预估/,
    );
    assert.match(
      await section.innerText(),
      en
        ? /not remaining Cloudflare account quota/
        : /不是 Cloudflare 账户剩余额度/,
    );
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1100 });
      await page.waitForFunction(
        () => document.documentElement.scrollWidth <= innerWidth,
      );
      if (process.env.PALSPROXY_SCREENSHOT_DIR) {
        await mkdir(process.env.PALSPROXY_SCREENSHOT_DIR, { recursive: true });
        await section.evaluate((element:HTMLElement)=>element.scrollIntoView({block:"center"}));
        await section.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `database-budget-${lang}-${width}.png`,
          ),
        });
      }
    }
    await section
      .getByRole("button", { name: en ? "Refresh" : "刷新", exact: true })
      .click();
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('configured headroom and explicit Paid slots are visible in capacity notices',async t=>{
  const browser=await launchBrowser();t.after(()=>browser.close());
  for(const profile of ['free','paid'] as const){
    const origin='http://127.0.0.1:'+(profile==='free'?18939:18940),f=await circleFixture(t,{runtime:true,origin,resourceProfile:profile,databaseBudget:JSON.stringify({headroom_percent:30,...(profile==='paid'?{agent_limit:2}:{})})});
    for(const lang of ['zh-CN','en']){
      const en=lang==='en',context=await spaContext(browser,f,origin,lang,'alice'),page=await context.newPage();
      page.setDefaultTimeout(20000);
      await page.goto(origin+'/#/machines');
      const count=page.getByText(en?'Suggested Agent limit: 2. Paired: 0 (including offline); reserved: 0; remaining: 2.':'本实例建议最多 2 个 Agent；已配对 0 个（含离线），临时预留 0 个，剩余 2 个。',{exact:true});
      await count.waitFor();
      const notice=page.getByRole('alert').filter({has:count});
      await notice.getByRole('button',{name:en?'View estimate assumptions and limits':'查看估算口径与限制',exact:true}).click();
      assert.match(await notice.innerText(),/30%/);
      assert.match(await notice.innerText(),/20,000/);
      for(const width of [390,1440]){await page.setViewportSize({width,height:1100});await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth);if(process.env.PALSPROXY_SCREENSHOT_DIR){await mkdir(process.env.PALSPROXY_SCREENSHOT_DIR,{recursive:true});await notice.evaluate((element:HTMLElement)=>element.scrollIntoView({block:"center"}));await notice.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`database-capacity-${profile}-${lang}-${width}.png`)});}}
      await context.close();
    }
  }
});
