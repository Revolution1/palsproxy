import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { sharedManagedSource } from "../fixtures/managed-record.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("managed source shows server records and routes its owner to the single editor in both languages", async (t) => {
  const origin = "http://127.0.0.1:18858";
  const f = await circleFixture(t, { runtime: true, origin });
  const id = await sharedManagedSource(f);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    const context = await spaContext(browser, f, origin, lang, "alice");
    const page = await context.newPage();
    await page.goto(origin+"/#/sources");
    await page.getByText(en?"0 active this month":"本月使用 0 人",{exact:true}).first().waitFor();
    if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,"traffic-card-"+lang+".png")});
    await page.goto(origin + `/#/sources/${id}?tab=usage`);
    await page.getByRole("heading",{name:en?"Traffic by member":"成员流量"}).waitFor();
    await page.goto(origin + `/#/sources/${id}`);
    const link = page.getByRole("link", {
      name: en ? "Manage server record" : "管理服务器记录",
      exact: true,
    });
    await link.waitFor();
    assert.equal(
      await page
        .getByLabel(en ? "Monthly cost" : "月度成本", { exact: true })
        .count(),
      0,
    );
    await link.click();
    assert.ok(page.url().includes(`/machines/${id}?tab=settings`));
    await page
      .getByRole("button", {
        name: en ? "Edit record" : "编辑记录",
        exact: true,
      })
      .click();
    const cost = page.getByLabel(en ? "Monthly cost" : "月度成本", {
      exact: true,
    });
    await cost.fill(en ? "25" : "20");
    await page
      .getByLabel(en ? "Monthly allowance (GB)" : "月流量额度（GB）", {
        exact: true,
      })
      .fill("150");
    await page.getByRole("combobox",{name:en?/Reset day/:/流量重置日/}).click();
    await page.getByRole("option",{name:en?"16":"15",exact:true}).click();
    const [saved] = await Promise.all([
      page.waitForResponse(
        (response: any) =>
          response.url().endsWith(`/machines/${id}/record`) &&
          response.request().method() === "PUT",
      ),
      page
        .getByRole("button", {
          name: en ? "Save record" : "保存记录",
          exact: true,
        })
        .click(),
    ]);
    assert.equal(saved.status(), 200);
    const machine = await (await f.request(`/machines/${id}`, "alice")).json();
    assert.equal(machine.record.reset_day,en?16:15);
    assert.equal(machine.record.monthly_cost, en ? 25 : 20);
    for (const route of [
      `/sources/${id}`,
      "/circle?tab=shares",
      "/sources?view=mine",
    ]) {
      await page.goto(origin + "/#" + route);
      if (route === "/sources?view=mine") {
        const card = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Travel server", exact: true }) });
        await card.getByRole("progressbar").waitFor();
        await card.getByText(/150 GB .*150 GB/).waitFor();
        if(process.env.PALSPROXY_SCREENSHOT_DIR)await card.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,"quota-"+lang+".png")});
        await card.getByRole("button", { name: en ? "View source" : "查看来源", exact: true }).click();
        await page.waitForURL((url: URL) => url.hash.split("?")[0] === "#/sources/" + id);
      }
      await page
        .getByText((en ? "25" : "20") + " CNY", { exact: false })
        .first()
        .waitFor();
      assert.equal(
        await page
          .getByLabel(en ? "Monthly cost" : "月度成本", { exact: true })
          .count(),
        0,
      );
      if (process.env.PALSPROXY_SCREENSHOT_DIR && route.startsWith("/sources/"))
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `managed-source-record-${lang}.png`,
          ),
          animations: "disabled",
          fullPage: true,
        });
    }
    await context.close();
    const friend = await spaContext(browser, f, origin, lang, "bob");
    const friendPage = await friend.newPage();
    await friendPage.goto(origin + `/#/sources/${id}`);
    await friendPage
      .getByText((en ? "25" : "20") + " CNY", { exact: false })
      .first()
      .waitFor();
    assert.equal(
      await friendPage
        .getByRole("link", {
          name: en ? "Manage server record" : "管理服务器记录",
          exact: true,
        })
        .count(),
      0,
    );
    assert.equal(
      await friendPage
        .getByLabel(en ? "Monthly cost" : "月度成本", { exact: true })
        .count(),
      0,
    );
    await friendPage.goto(origin + `/#/sources/${id}?tab=usage`);
    await friendPage.getByRole("heading",{name:en?"My traffic":"我的流量"}).waitFor();
    assert.equal(await friendPage.getByRole("progressbar").count(),0);
    await friend.close();
  }
});
