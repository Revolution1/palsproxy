import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as pause } from "node:timers/promises";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fixture } from "../fixtures/certificate-task.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("five-minute Trojan usage displays measured deltas in both languages and viewport sizes", async (t) => {
  const origin = "http://127.0.0.1:18934",
    x = await fixture(t, true, { origin }),
    f = x.f,
    auth = { Authorization: "Bearer " + x.token };
  const configuration = await (
      await f.request(
        "/agent/control-snapshot",
        "unknown",
        "GET",
        undefined,
        auth,
      )
    ).json(),
    node = configuration.configuration.nodes[0];
  const created = await f.db
    .prepare(
      "SELECT created_at FROM node_config_versions WHERE node_id=? AND revision=?",
    )
    .bind(node.node_id, node.revision)
    .first<string>("created_at");
  const first = Date.parse(created!) - 299000,
    last = first + 300000;
  if (last >= Date.now()) await pause(last - Date.now() + 10);
  for (let i = 0; i < 2; i++) {
    const response = await f.request(
      "/agent/usage",
      "unknown",
      "POST",
      {
        batch_id: "economy-ui-" + i,
        node_id: node.node_id,
        revision: node.revision,
        epoch: "economy-ui",
        sampled_at: new Date(first + i * 300000).toISOString(),
        members: node.members.map((m: any, index: number) => ({
          member_id: m.member_id,
          upload_bytes:
            index === 0
              ? (9007199254740993n + BigInt(i) * 10n).toString()
              : "0",
          download_bytes: "0",
        })),
      },
      auth,
    );
    assert.equal(response.status, 200, await response.clone().text());
  }
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(20000);
    const errors: string[] = [];
    page.on("pageerror", (e: Error) => errors.push(e.message));
    await page.goto(origin + `/#/machines/${x.machine}?tab=monitoring`);
    const chart = page.getByRole("group", {
      name: en ? "Traffic history" : "流量曲线",
      exact: true,
    });
    await chart.waitFor();
    await page.getByText("0.0333", { exact: true }).first().waitFor();
    assert.equal(await chart.getByText(/E[-−]/).count(), 0);
    await page.getByText("B/s", { exact: true }).first().waitFor();
    const upload = page.getByRole("button", {
      name: en ? "Upload" : "上传",
      exact: true,
    });
    const download = page.getByRole("button", {
      name: en ? "Download" : "下载",
      exact: true,
    });
    await upload.click();
    assert(await download.isDisabled());
    await upload.click();
    // Keep labels in sync with the public i18n contract, not chart internals.
    const tableButton = page.getByRole("button", {
      name: en ? "Sample data" : "采样数据表",
      exact: true,
    });
    await tableButton.click();
    await page.getByRole("cell", { name: "10 B", exact: true }).waitFor();
    assert.equal(
      await page.getByRole("cell", { name: "10 B", exact: true }).count(),
      1,
    );
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1200 });
      // Recharts observes the actual container resize asynchronously.
      await page.waitForFunction(
        () => document.documentElement.scrollWidth <= innerWidth,
        undefined,
        { timeout: 3000 },
      );
      if (process.env.PALSPROXY_SCREENSHOT_DIR) {
        await mkdir(process.env.PALSPROXY_SCREENSHOT_DIR, { recursive: true });
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `economy-traffic-${lang}-${width}.png`,
          ),
          fullPage: true,
        });
      }
      const overflow = await page.evaluate(() => ({
        width: innerWidth,
        scroll: document.documentElement.scrollWidth,
        elements: Array.from(document.querySelectorAll("main *"))
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.right > innerWidth + 1;
          })
          .slice(0, 24)
          .map((el) => ({
            tag: el.tagName,
            class: el.className,
            width: el.getBoundingClientRect().width,
            right: el.getBoundingClientRect().right,
            overflow: getComputedStyle(el).overflowX,
          })),
      }));
      assert(overflow.scroll <= overflow.width, JSON.stringify(overflow));
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});
