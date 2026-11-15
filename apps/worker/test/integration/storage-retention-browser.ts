import test from "node:test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { retainedFixture } from "../fixtures/storage-retention.ts";
import { StorageRetentionRepository } from "../../src/repositories/storage-retention.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
async function shot(page: any, section: any, name: string) {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 1100 });
    await page.waitForFunction(
      () => document.documentElement.scrollWidth <= innerWidth,
      undefined,
      { timeout: 3000 },
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR) {
      await mkdir(process.env.PALSPROXY_SCREENSHOT_DIR, { recursive: true });
      await section.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          name + "-" + width + ".png",
        ),
      });
    }
  }
}
test("storage retention settings save once, validate watermarks and persist in both languages", async (t) => {
  const origin = "http://127.0.0.1:18936",
    f = await circleFixture(t, { runtime: true, origin }),
    browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang, "owner"),
      page = await context.newPage();
    page.setDefaultTimeout(20000);
    const errors: string[] = [];
    page.on("pageerror", (e: Error) => errors.push(e.message));
    await page.goto(origin + "/#/admin/limits");
    const section = page.getByRole("region", {
      name: en ? "Automatic history retention" : "自动历史保留",
      exact: true,
    });
    const budget = section.getByRole("spinbutton", {
      name: en ? "Database budget (MB)" : "数据库预算（MB）",
      exact: true,
    });
    await budget.waitFor();
    const minimum = section.getByRole("spinbutton", {
      name: en
        ? "Minimum detail retention (days, at least 8)"
        : "最短明细保留天数（至少 8 天）",
      exact: true,
    });
    await budget.fill(en ? "110" : "100");
    await minimum.fill("14");
    const low = section.getByRole("spinbutton", {
      name: en ? "Stop cleanup at (%)" : "停止清理水位（%）",
      exact: true,
    });
    await low.fill("79");
    const save = section.getByRole("button", {
      name: en ? "Save" : "保存",
      exact: true,
    });
    await save.click();
    await section.getByRole("alert").first().waitFor();
    await low.fill("60");
    const checkbox = section.getByRole("checkbox", {
      name: en ? "Enable automatic retention" : "启用自动保留与回收",
      exact: true,
    });
    await checkbox.focus();
    if (await checkbox.isChecked()) await page.keyboard.press("Space");
    const reply = page.waitForResponse(
      (r: any) =>
        r.url().endsWith("/api/v1/admin/storage-retention") &&
        r.request().method() === "PATCH",
    );
    await save.click();
    assert.equal((await reply).status(), 200);
    await page.reload();
    await budget.waitFor();
    assert.equal(await budget.inputValue(), en ? "110" : "100");
    assert.equal(await minimum.inputValue(), "14");
    assert.equal(await checkbox.isChecked(), false);
    await shot(page, section, "storage-retention-" + lang);
    assert.deepEqual(errors, []);
    await context.close();
  }
});
test("retained history warning is shown for an old monitoring window with reclaimed samples", async (t) => {
  const origin = "http://127.0.0.1:18937",
    x = await retainedFixture(t, { runtime: true, origin });
  const result = await new StorageRetentionRepository(x.f.db).run(x.now);
  assert.equal(result.compacted, 32);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, x.f, origin, lang);
    // Simulate an old window in a long-lived tab; all API data remains real.
    await context.addInitScript(
      (at: number) => {
        Date.now = () => at;
      },
      x.old + 3.5 * 3600000,
    );
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    await page.goto(origin + `/#/machines/${x.machine}?tab=overview`);
    const monitor = page.getByRole("region", {
      name: en ? "Monitoring" : "运行监控",
      exact: true,
    });
    await monitor
      .getByText(
        en
          ? "Automatic retention removed older detailed samples in this range. The curve may be incomplete; current day/month totals and cumulative counters remain protected."
          : "自动保留策略已回收此范围内的部分旧明细，曲线可能不完整；当前日/月总量与累计计数仍受保护。",
        { exact: true },
      )
      .waitFor();
    await monitor
      .getByRole("group", {
        name: en ? "Traffic history" : "流量曲线",
        exact: true,
      })
      .waitFor();
    await monitor
      .getByRole("button", {
        name: en ? "Sample data" : "采样数据表",
        exact: true,
      })
      .click();
    await monitor
      .getByRole("cell", { name: "10 B", exact: true })
      .first()
      .waitFor();
    await shot(page, monitor, "storage-retention-history-" + lang);
    await context.close();
  }
  await new StorageRetentionRepository(x.f.db).run(x.now + 900000);
  await new StorageRetentionRepository(x.f.db).run(x.now + 1800000);
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, x.f, origin, lang, "owner"),
      page = await context.newPage();
    await page.goto(origin + "/#/admin/limits");
    const section = page.getByRole("region", {
      name: en ? "Automatic history retention" : "自动历史保留",
      exact: true,
    });
    await section.getByRole("alert").waitFor();
    await shot(page, section, "storage-retention-protected-" + lang);
    await context.close();
  }
});
