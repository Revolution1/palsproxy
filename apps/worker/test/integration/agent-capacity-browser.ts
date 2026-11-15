import {estimatedFreeAgentLimit} from "@palsproxy/contracts";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
test("Free capacity warning and server refusal remain clear in both languages and viewport sizes", async (t) => {
  const origin = "http://127.0.0.1:18931";
  const f = await circleFixture(t, {
    runtime: true,
    resourceProfile: "free",
    origin,
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const create = async (name: string) => {
    const r = await f.request("/machines", "alice", "POST", { name });
    assert.equal(r.status, 201);
    return r.json();
  };
  const a = await create("Capacity A"),
    b = await create("Capacity B");
  for(let i=0;i<estimatedFreeAgentLimit-1;i++) {
    const m=await create("Capacity reserved "+i);
    assert.equal((await f.request(`/machines/${m.id}/enrollment`,"alice","POST",{},{"If-Match":'"1"'})).status,200);
  }
  let reserved = false;
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e: Error) => errors.push(e.message));
    await page.goto(origin + "/#/machines");
    await page
      .getByText(
        en
          ? "Free daily quota protection · estimated capacity"
          : "Free 每日额度保护 · 容量估算",
        { exact: true },
      )
      .waitFor();
    if (!reserved) {
      const r = await f.request(
        `/machines/${a.id}/enrollment`,
        "alice",
        "POST",
        {},
        { "If-Match": '"1"' },
      );
      assert.equal(r.status, 200);
      reserved = true;
      await page.reload();
    }
    await page
      .getByText(en ? "No pairing slots remain." : "配对名额已满。", {
        exact: false,
      })
      .waitFor();
    assert(await page.getByRole("button",{name:en?"Add server":"添加服务器",exact:true}).isDisabled());
    const details = page.getByRole("button", {
      name: en ? "View estimate assumptions and limits" : "查看估算口径与限制",
      exact: true,
    });
    await details.focus();
    await page.keyboard.press("Enter");
    await page.getByText(/12,772/).waitFor();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.env.PALSPROXY_SCREENSHOT_DIR) {
        mkdirSync(process.env.PALSPROXY_SCREENSHOT_DIR, { recursive: true });
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `agent-capacity-${lang}-${width}.png`,
          ),
        });
      }
    }
    await page.goto(origin + "/#/machines/" + b.id);
    await page
      .getByRole("button", {
        name: en ? "Pair Agent" : "配对 Agent",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("button", {
        name: en ? "Generate pairing token" : "生成配对令牌",
        exact: true,
      })
      .click();
    await dialog
      .getByText(
        en
          ? "Agent pairing capacity is full. Check the deployment budget."
          : "Agent 配对名额已满，请检查部署预算。",
        { exact: true },
      )
      .waitFor();
    assert.equal(await dialog.locator("input[readonly]").count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
  }
});
