import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { digest } from "../../src/services/setup.ts";
import {
  launchBrowser,
  spaContext,
  activateWithKeyboard,
} from "../fixtures/spa-browser.ts";

test("member port capacity is visible, cancellable and expanded with one save in both languages", async (t) => {
  const origin = "http://127.0.0.1:18910",
    f = await circleFixture(t, { runtime: true, origin }),
    browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(10000);
    const machine = await (
      await f.request("/machines", "alice", "POST", {
        name: "Member ports " + lang,
      })
    ).json();
    await f.db
      .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
      .bind(machine.id)
      .run();
    const response = await f.request(
      `/machines/${machine.id}/nodes`,
      "alice",
      "POST",
      {
        name: "ChaCha member ports",
        settings: {
          protocol: "shadowsocks",
          cipher: "2022-blake3-chacha20-poly1305",
          listen: "127.0.0.1",
          port: 20000,
          listen_port_end: 20001,
          server: "node.invalid",
          server_port: 30000,
          server_port_end: 30001,
        },
      },
      { "If-Match": '"1"' },
    );
    assert.equal(response.status, 201, await response.clone().text());
    const node = await response.json(),
      path = `/machines/${machine.id}/nodes/${node.node_id}`;
    const token = "pm_" + crypto.randomUUID().replaceAll("-", "").repeat(2);
    await f.db
      .prepare(
        "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
      )
      .bind(crypto.randomUUID(), machine.id, await digest(token))
      .run();
    const preview = await (
      await f.request(
        `/sources/${machine.id}/sharing/preview`,
        "alice",
        "POST",
        {
          sharing: {
            visibility: "circle",
            groups: [],
            excluded_member_ids: [],
          },
          distribution: null,
        },
      )
    ).json();
    const shared = await f.request(
      `/sources/${machine.id}/sharing`,
      "alice",
      "PUT",
      { ...preview.proposal, preview_token: preview.preview_token },
      { "If-Match": `"${preview.revision}"` },
    );
    assert.equal(shared.status, 200, await shared.clone().text());
    const config = await f.request(
      "/agent/configuration",
      "unknown",
      "GET",
      undefined,
      { Authorization: "Bearer " + token },
    );
    assert.equal(config.status, 200);
    await page.goto(origin + "/#" + path);
    const capacity = page.getByRole("region", {
      name: en ? "Member port capacity" : "成员端口容量",
    });
    await capacity
      .getByText(en ? "Waiting members" : "等待成员", { exact: true })
      .waitFor();
    assert.deepEqual(await capacity.locator("dd").allTextContents(), [
      "2",
      "2",
      "2",
    ]);
    const shot = async (name: string) => {
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `${name}-${lang}.png`,
          ),
          animations: "disabled",
        });
    };
    await shot("capacity");
    const open = async () => {
      await activateWithKeyboard(
        page.getByRole("button", {
          name: en ? "Edit endpoint" : "编辑入口",
          exact: true,
        }),
      );
      return page.getByRole("dialog");
    };
    const listener = en
        ? "Last listening port (optional)"
        : "监听结束端口（可选）",
      published = en
        ? "Last published port (optional)"
        : "公布结束端口（可选）";
    let dialog = await open();
    assert.equal(
      await dialog.getByLabel(listener, { exact: true }).inputValue(),
      "20001",
    );
    await dialog.getByLabel(listener, { exact: true }).fill("20003");
    await activateWithKeyboard(
      dialog.getByRole("button", { name: en ? "Cancel" : "取消", exact: true }),
    );
    await page
      .getByRole("alertdialog")
      .getByRole("button", {
        name: en ? "Discard and leave" : "放弃修改并离开",
        exact: true,
      })
      .click();
    await dialog.waitFor({ state: "hidden" });
    dialog = await open();
    assert.equal(
      await dialog.getByLabel(listener, { exact: true }).inputValue(),
      "20001",
    );
    await dialog.getByLabel(listener, { exact: true }).fill("20003");
    await dialog.getByLabel(published, { exact: true }).fill("30003");
    await dialog.getByLabel(listener, { exact: true }).scrollIntoViewIfNeeded();
    await shot("edit-range");
    await activateWithKeyboard(
      dialog.getByRole("button", { name: en ? "Save" : "保存", exact: true }),
    );
    await dialog.waitFor({ state: "hidden" });
    const detail = await (await f.request(path, "alice")).json();
    assert.equal(detail.node.pending_member_count, 0);
    assert.equal(detail.node.member_ids.length, 4);
    await page.goto(origin + "/#" + path + "?tab=connection");
    await page.getByText("30000–30003", { exact: true }).waitFor();
    assert.deepEqual(
      await page
        .getByRole("region", {
          name: en ? "Member port capacity" : "成员端口容量",
        })
        .locator("dd")
        .allTextContents(),
      ["4", "4", "0"],
    );
    await shot("connection");
    await context.close();
  }
});
