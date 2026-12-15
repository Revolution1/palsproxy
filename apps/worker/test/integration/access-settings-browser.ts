import { activateWithKeyboard, assertAuditSurface, launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";

for (const lang of ["zh-CN", "en"])
  test("access settings browser " + lang, async (t) => {
    const origin = "http://127.0.0.1:18835";
    const f = await circleFixture(t, { runtime: true, origin });
    assert.equal(
      (
        await f.request("/auth/password", "owner", "POST", {
          password: "Test-Access-Password-123!",
        })
      ).status,
      200,
    );
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const context = await spaContext(browser, f, origin, lang, "owner");
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e: Error) => errors.push(e.message));
    await page.goto(origin + "/#/admin/access");
    await page
      .getByRole("heading", {
        name: lang === "en" ? "Registration and access" : "注册与访问",
        exact: true,
      })
      .waitFor();
    const days = page.getByRole("spinbutton", {
      name:
        lang === "en" ? "New invitation lifetime (days)" : "新邀请有效期（天）",
      exact: true,
    });
    await days.fill("5");
    const saved = page.waitForResponse(
      (r: any) =>
        r.url().endsWith("/api/v1/admin/access") &&
        r.request().method() === "PATCH",
    );
    await activateWithKeyboard(
      page.getByRole("button", {
        name: lang === "en" ? "Save" : "保存",
        exact: true,
      }),
    );
    assert.equal((await saved).status(), 200);
    await page.reload();
    await days.waitFor();
    assert.equal(await days.inputValue(), "5");
    await page.screenshot({
      path: resolve(
        process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
        "admin-access-" + lang + ".png",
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
    const member = await spaContext(browser, f, origin, lang, "alice");
    const mp = await member.newPage();
    await mp.goto(origin + "/#/invitations");
    await mp
      .getByText(
        lang === "en"
          ? "Current policy does not allow you to create invitations. You can still review and revoke existing invitations."
          : "当前策略不允许你创建邀请。已有邀请仍可查看和撤销。",
        { exact: true },
      )
      .waitFor();
    await assertAuditSurface(mp);
    await member.close();
  });

test("access policy conflict, cancel, readonly admin, member invitation and Key limits", async (t) => {
  const origin = "http://127.0.0.1:18837";
  const f = await circleFixture(t, { runtime: true, origin });
  await f.request("/auth/password", "owner", "POST", {
    password: "Test-Access-Password-123!",
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const owner = await spaContext(browser, f, origin, "en", "owner");
  const page = await owner.newPage();
  await page.goto(origin + "/#/admin/access");
  const days = page.getByRole("spinbutton", {
    name: "New invitation lifetime (days)",
    exact: true,
  });
  await days.fill("8");
  const original = await (await f.request("/admin/access", "owner")).json();
  const { revision, environment, member_count, ...input } = original;
  const updated = await f.request(
    "/admin/access",
    "owner",
    "PATCH",
    { ...input, invitation_days: 6, member_invitations: true, key_days: 2 },
    { "If-Match": '"' + revision + '"' },
  );
  assert.equal(updated.status, 200);
  const conflict = page.waitForResponse(
    (r: any) =>
      r.url().endsWith("/api/v1/admin/access") &&
      r.request().method() === "PATCH",
  );
  await activateWithKeyboard(
    page.getByRole("button", { name: "Save", exact: true }),
  );
  assert.equal((await conflict).status(), 409);
  assert.equal(await days.inputValue(), "8");
  await activateWithKeyboard(
    page.getByRole("button", { name: "Load latest content", exact: true }),
  );
  await activateWithKeyboard(
    page.getByRole("alertdialog").getByRole("button").last(),
  );
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLInputElement>("#access-invitation_days")
        ?.value === "6",
  );
  await days.fill("9");
  await activateWithKeyboard(
    page.getByRole("button", { name: "Cancel", exact: true }),
  );
  await activateWithKeyboard(
    page.getByRole("alertdialog").getByRole("button").last(),
  );
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLInputElement>("#access-invitation_days")
        ?.value === "6",
  );
  assert.equal(
    (await (await f.request("/admin/access", "owner")).json()).revision,
    revision + 1,
  );
  await assertAuditSurface(page);
  await owner.close();
  const admin = await spaContext(browser, f, origin, "en", "admin");
  const ap = await admin.newPage();
  await ap.goto(origin + "/#/admin/access");
  const adminDays = ap.getByRole("spinbutton", {
    name: "New invitation lifetime (days)",
    exact: true,
  });
  await adminDays.waitFor();
  assert.equal(await adminDays.isDisabled(), true);
  assert.equal(
    await ap.getByRole("button", { name: "Save", exact: true }).count(),
    0,
  );
  await ap.screenshot({
    path: resolve(
      process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
      "admin-access-readonly-en.png",
    ),
    fullPage: true,
  });
  await assertAuditSurface(ap);
  await admin.close();
  const member = await spaContext(browser, f, origin, "en", "alice");
  const mp = await member.newPage();
  await mp.goto(origin + "/#/invitations");
  const created = mp.waitForResponse(
    (r: any) =>
      r.url().endsWith("/api/v1/invitations") &&
      r.request().method() === "POST",
  );
  await activateWithKeyboard(
    mp.getByRole("button", { name: "Create invitation", exact: true }),
  );
  const response = await created;
  assert.equal(response.status(), 201);
  const invite = await response.json();
  const stored = await f.db
    .prepare(
      "SELECT created_by,expires_at-created_at AS lifetime FROM invitations WHERE id=?",
    )
    .bind(invite.id)
    .first<{ created_by: string; lifetime: number }>();
  assert.equal(stored!.created_by, f.ids.alice);
  assert.equal(stored!.lifetime, 6 * 86400);
  await mp.reload();
  await mp.getByRole("button", { name: "Recover link", exact: true }).waitFor();
  await mp.screenshot({
    path: resolve(
      process.env.PALSPROXY_SCREENSHOT_DIR || "/tmp",
      "member-invitations-en.png",
    ),
    fullPage: true,
  });
  await mp.goto(origin + "/#/automation");
  await activateWithKeyboard(
    mp.getByRole("button", { name: "Create key", exact: true }),
  );
  const validity = mp.getByRole("combobox", { name: "Validity", exact: true });
  await activateWithKeyboard(validity);
  assert.deepEqual(await mp.getByRole("option").allTextContents(), [
    "1 day",
    "2 days",
    "Never expires",
  ]);
  await mp.keyboard.press("Escape");
  await activateWithKeyboard(
    mp.getByRole("dialog").getByRole("button", { name: "Close", exact: true }),
  );
  await assertAuditSurface(mp);
  await member.close();
});
