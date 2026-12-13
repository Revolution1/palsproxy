import {
  activateWithKeyboard,
  assertAuditSurface,
  launchBrowser,
  spaContext,
} from "../fixtures/spa-browser.ts";

import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";

for (const lang of ["zh-CN", "en"])
  test("source governance owner handoff browser " + lang, async (t) => {
    const origin = "http://127.0.0.1:18843";
    const f = await circleFixture(t, { runtime: true, origin });
    const created = await f.request("/sources", "alice", "POST", {
      name: "Personal travel nodes",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "private.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "private-secret",
        },
      ],
    });
    assert.equal(created.status, 201);
    const source = await created.json();
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const admin = await spaContext(browser, f, origin, lang, "owner"),
      member = await spaContext(browser, f, origin, lang, "alice");
    const ap = await admin.newPage(),
      mp = await member.newPage();
    const errors: string[] = [];
    for (const p of [ap, mp])
      p.on("pageerror", (e: Error) => errors.push(e.message));
    await ap.goto(origin + "/#/admin/resources");
    const quarantine = lang === "en" ? "Quarantine source" : "隔离来源";
    await activateWithKeyboard(
      ap
        .getByRole("button", { name: quarantine, exact: true })
        .filter({ visible: true }),
    );
    const dialog = ap.getByRole("dialog");
    await activateWithKeyboard(
      dialog.getByRole("button", {
        name: lang === "en" ? "Quarantine source" : "隔离来源",
        exact: true,
      }),
    );
    const reason = dialog.getByRole("textbox", {
      name: lang === "en" ? "Reason" : "处理原因",
      exact: true,
    });
    await ap.waitForFunction(
      () =>
        document
          .querySelector("#governance-reason")
          ?.getAttribute("aria-invalid") === "true",
    );
    assert.equal(
      await reason.getAttribute("aria-describedby"),
      "governance-reason-error",
    );
    await ap.waitForFunction(
      () => document.activeElement?.id === "governance-reason",
    );
    assert.equal(
      (await (await f.request("/sources/" + source.id, "alice")).json())
        .governance?.state ?? "clear",
      "clear",
    );
    await ap.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        "governance-form-" + lang + ".png",
      ),
      fullPage: true,
    });
    await dialog
      .getByRole("textbox", {
        name: lang === "en" ? "Reason" : "处理原因",
        exact: true,
      })
      .fill("Please review source quality");
    await activateWithKeyboard(
      dialog.getByRole("button", {
        name: lang === "en" ? "Quarantine source" : "隔离来源",
        exact: true,
      }),
    );
    await dialog.waitFor({ state: "hidden" });
    await ap
      .getByText(lang === "en" ? "Quarantined" : "已隔离", { exact: true })
      .filter({ visible: true })
      .waitFor();
    await ap
      .getByText(
        lang === "en"
          ? "An administrator can release quarantine. The source owner then reviews the source and resumes distribution."
          : "管理员可解除隔离，随后由来源所有者检查并恢复提供。",
        { exact: true },
      )
      .filter({ visible: true })
      .waitFor();
    await mp.goto(origin + "/#/sources/" + source.id);
    await mp
      .getByText("Please review source quality", { exact: true })
      .waitFor();
    await ap.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        "governance-" + lang + ".png",
      ),
      fullPage: true,
    });
    await mp.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        "governance-owner-" + lang + ".png",
      ),
      fullPage: true,
    });
    await activateWithKeyboard(
      ap
        .getByRole("button", {
          name: lang === "en" ? "Release quarantine" : "解除隔离",
          exact: true,
        })
        .filter({ visible: true }),
    );
    await dialog
      .getByRole("textbox", {
        name: lang === "en" ? "Reason" : "处理原因",
        exact: true,
      })
      .fill("Ready for owner review");
    await activateWithKeyboard(
      dialog.getByRole("button", {
        name: lang === "en" ? "Release quarantine" : "解除隔离",
        exact: true,
      }),
    );
    await dialog.waitFor({ state: "hidden" });
    const current = await (
      await f.request("/sources/" + source.id, "alice")
    ).json();
    assert.equal(current.governance.state, "review");
    assert.equal(current.distribution_paused, true);
    assert.equal(current.sharing.visibility, "private");
    await ap
      .getByText(
        lang === "en"
          ? "Waiting for the source owner to review and resume distribution."
          : "等待来源所有者检查内容并恢复提供。",
        { exact: true },
      )
      .filter({ visible: true })
      .waitFor();
    await mp.reload();
    await mp.getByText("Ready for owner review", { exact: true }).waitFor();
    for (const p of [ap, mp])
      assert.equal(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
    assert.deepEqual(errors, []);
    await assertAuditSurface(ap);
    await admin.close();
    await assertAuditSurface(mp);
    await member.close();
  });
