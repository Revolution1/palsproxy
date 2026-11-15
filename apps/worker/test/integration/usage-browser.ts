import { activateWithKeyboard, assertAuditSurface, launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";

for (const lang of ["zh-CN", "en"])
  test(
    "usage settings persist, cancel safely and fit the viewport " + lang,
    async (t) => {
      const origin = "http://127.0.0.1:18841",
        f = await circleFixture(t, { runtime: true, origin });
      const browser = await launchBrowser();
      t.after(() => browser.close());
      const context = await spaContext(browser, f, origin, lang, "owner"),
        page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e: Error) => errors.push(e.message));
      await page.goto(origin + "/#/admin/limits");
      await page
        .getByRole("heading", {
          name: lang === "en" ? "Usage and limits" : "用量与限制",
          exact: true,
        })
        .waitFor();
      const field = page.getByRole("spinbutton", {
        name: lang === "en" ? "Daily fetches" : "每日抓取次数",
        exact: true,
      });
      await field.fill("13");
      await page
        .getByText(
          lang === "en"
            ? "You are lowering limits. Review the impact."
            : "正在降低限制，请确认影响",
          { exact: true },
        )
        .waitFor();
      await activateWithKeyboard(
        page.getByRole("form",{name:lang==="en"?"Usage and limits":"用量与限制",exact:true}).getByRole("button", {
          name: lang === "en" ? "Cancel" : "取消",
          exact: true,
        }),
      );
      await activateWithKeyboard(
        page.getByRole("alertdialog").getByRole("button").last(),
      );
      assert.equal(await field.inputValue(), "1000");
      await field.fill("13");
      const saved = page.waitForResponse(
        (r: any) =>
          r.url().endsWith("/api/v1/admin/limits") &&
          r.request().method() === "PATCH",
      );
      await activateWithKeyboard(
        page.getByRole("form",{name:lang==="en"?"Usage and limits":"用量与限制",exact:true}).getByRole("button", {
          name: lang === "en" ? "Save" : "保存",
          exact: true,
        }),
      );
      assert.equal((await saved).status(), 200);
      await page.reload();
      await field.waitFor();
      assert.equal(await field.inputValue(), "13");
      assert.equal(
        (await (await f.request("/admin/limits", "owner")).json()).policy
          .daily_fetches,
        13,
      );
      await page.evaluate(() => {
        (document.activeElement as HTMLElement)?.blur();
        window.scrollTo(0, 0);
      });
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
          "usage-" + lang + ".png",
        ),
        fullPage: true,
      });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      assert.deepEqual(errors, []);
      await assertAuditSurface(page);
      await context.close();
    },
  );
