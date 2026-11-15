import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("group change preview is cancellable and refreshes stale sharing before confirmation", async (t) => {
  const origin = "http://127.0.0.1:18848";
  const f = await circleFixture(t, { runtime: true, origin });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      name = "Travel " + lang;
    const group = await (
      await f.request("/groups", "owner", "POST", { name })
    ).json();
    await f.request(
      `/groups/${group.id}/members`,
      "owner",
      "PUT",
      { member_ids: [f.ids.owner, f.ids.bob] },
      { "If-Match": '"1"' },
    );
    const source = await (
      await f.request("/sources", "owner", "POST", {
        name: "Friends source",
        kind: "manual",
        nodes: [
          {
            name: "Node",
            protocol: "ss",
            server: "edge.example.invalid",
            port: 443,
            password: "synthetic-secret",
            cipher: "aes-128-gcm",
          },
        ],
      })
    ).json();
    const sharing = await (
      await f.request(
        `/sources/${source.id}/sharing/preview`,
        "owner",
        "POST",
        {
          sharing: {
            visibility: "groups",
            groups: [
              {
                id: group.id,
                revision: 2,
                member_ids: [f.ids.owner, f.ids.bob],
              },
            ],
            excluded_member_ids: [],
          },
          distribution: null,
        },
      )
    ).json();
    assert.equal(
      (
        await f.request(
          `/sources/${source.id}/sharing`,
          "owner",
          "PUT",
          { ...sharing.proposal, preview_token: sharing.preview_token },
          { "If-Match": '"1"' },
        )
      ).status,
      200,
    );
    const context = await spaContext(browser, f, origin, lang, "owner"),
      page = await context.newPage();
    await page.goto(origin + "/#" + (process.env.PALSPROXY_GROUPS_ROUTE || "/circle?tab=groups"));
    const card = page
      .locator("article")
      .filter({ has: page.getByRole("heading", { name, exact: true }) });
    await card
      .getByRole("button", { name: en ? "Edit" : "编辑", exact: true })
      .click();
    const editor = page.getByRole("dialog", { name, exact: true });
    await editor.getByRole("checkbox", { name: /bob/ }).uncheck();
    await editor.getByRole("checkbox", { name: /alice/ }).check();
    const openPreview = () =>
      editor
        .getByRole("button", {
          name: en ? "Save group" : "保存分组",
          exact: true,
        })
        .click();
    await openPreview();
    const confirm = page.getByRole("dialog", {
      name: en ? "Confirm group change" : "确认分组变更",
      exact: true,
    });
    const affected = confirm
      .locator("section")
      .filter({
        has: page.getByRole("heading", { name: "Friends source", exact: true }),
      });
    await affected.waitFor();
    assert.deepEqual(await affected.locator("dd").allTextContents(), [
      "0",
      "1",
      "0",
      "1",
    ]);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `${process.env.PALSPROXY_GROUPS_ROUTE ? "admin-" : ""}group-impact-${lang}.png`,
        ),
        animations: "disabled",
      });
    await confirm
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true })
      .click();
    assert.equal(
      await editor.getByRole("checkbox", { name: /alice/ }).isChecked(),
      true,
    );
    const before = (
      await (await f.request("/groups", "owner")).json()
    ).items.find((g: any) => g.id === group.id);
    assert.equal(before.revision, 2);
    await openPreview();
    await affected.waitFor();
    await f.db
      .prepare(
        "DELETE FROM source_group_grants WHERE source_id=? AND member_id=?",
      )
      .bind(source.id, f.ids.bob)
      .run();
    const rejected = page.waitForResponse(
      (r: any) =>
        r.request().method() === "PATCH" &&
        r.url().endsWith("/groups/" + group.id),
    );
    await confirm
      .getByRole("button", {
        name: en ? "Confirm save" : "确认保存",
        exact: true,
      })
      .click();
    assert.equal((await rejected).status(), 409);
    const refresh = confirm.getByRole("button", {
      name: en ? "Refresh preview" : "重新预览",
      exact: true,
    });
    await refresh.waitFor();
    assert.equal(
      await confirm
        .getByRole("button", {
          name: en ? "Confirm save" : "确认保存",
          exact: true,
        })
        .isDisabled(),
      true,
    );
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `group-impact-stale-${lang}.png`,
        ),
        animations: "disabled",
      });
    await refresh.click();
    await refresh.waitFor({ state: "hidden" });
    await affected.waitFor();
    assert.deepEqual(await affected.locator("dd").allTextContents(), [
      "0",
      "0",
      "0",
      "1",
    ]);
    const saved = page.waitForResponse(
      (r: any) =>
        r.request().method() === "PATCH" &&
        r.url().endsWith("/groups/" + group.id),
    );
    await confirm
      .getByRole("button", {
        name: en ? "Confirm save" : "确认保存",
        exact: true,
      })
      .click();
    assert.equal((await saved).status(), 200);
    await confirm.waitFor({ state: "hidden" });
    await editor.waitFor({ state: "hidden" });
    const after = (
      await (await f.request("/groups", "owner")).json()
    ).items.find((g: any) => g.id === group.id);
    assert.deepEqual(after.member_ids, [f.ids.owner, f.ids.alice].sort());
    assert.equal(
      (await f.request(`/sources/${source.id}`, "alice")).status,
      404,
    );
    await context.close();
  }
});
