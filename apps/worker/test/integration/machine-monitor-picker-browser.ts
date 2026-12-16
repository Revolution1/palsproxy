import {
  activateWithKeyboard,
  assertAuditSurface,
  launchBrowser,
  spaContext,
} from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "../fixtures/circle.ts";

test("monitor picker searches and paginates independently, restores selection and hides inaccessible observations", async (t) => {
  const origin = "http://127.0.0.1:18892",
    f = await circleFixture(t, { runtime: true, origin });
  for (let i = 0; i < 52; i++)
    assert.equal(
      (
        await f.request("/machines", "alice", "POST", {
          name: "Picker server " + String(i).padStart(2, "0"),
        })
      ).status,
      201,
    );
  await f.db
    .prepare(
      "UPDATE machines SET enrollment_state='paired' WHERE name LIKE 'Picker server %'",
    )
    .run();
  const bob = await (
    await f.request("/machines", "bob", "POST", { name: "Private Bob" })
  ).json();
  const first = await (await f.request("/machines", "alice")).json();
  assert(first.next_cursor);
  const second = await (
      await f.request("/machines?cursor=" + first.next_cursor, "alice")
    ).json(),
    target = second.items[0];
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await spaContext(browser, f, origin, "en"),
    page = await context.newPage();
  await page.goto(
    origin +
      "/#/machines?q=Missing&monitor=" +
      first.items[0].id +
      "#server-monitor",
  );
  const monitor = page.locator(".machine-detail-page");
  await monitor
    .getByRole("tab", { name: "System resources", exact: true })
    .click();
  await monitor.getByRole("combobox", { name: "Time range" }).click();
  await page.getByRole("option", { name: /6/ }).click();
  // Let the range selector restore focus before opening a second keyboard menu.
  await monitor.locator('[role="combobox"]:focus').waitFor();
  await page.waitForURL(/hours=6/);
  await activateWithKeyboard(
    monitor.getByTitle("Switch server", { exact: true }),
  );
  const menu = page.getByRole("menu", { name: "Choose server" });
  await menu
    .getByRole("menuitemradio", { name: first.items[0].name, checked: true })
    .waitFor();
  assert.equal(await page.getByRole("dialog").count(), 0);
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  await activateWithKeyboard(
    monitor.getByTitle("Switch server", { exact: true }),
  );
  await activateWithKeyboard(
    menu.getByRole("menuitem", { name: "Next page", exact: true }),
  );
  await activateWithKeyboard(
    menu.getByRole("menuitemradio", { name: target.name, exact: true }),
  );
  await monitor
    .getByRole("heading", { name: target.name, exact: true })
    .waitFor();
  assert(page.url().includes("q=Missing"));
  assert(page.url().includes("/machines/" + target.id));
  await page.reload();
  await monitor
    .getByRole("heading", { name: target.name, exact: true })
    .waitFor();
  await activateWithKeyboard(
    monitor.getByRole("tab", { name: "System resources", exact: true }),
  );
  await activateWithKeyboard(
    monitor.getByTitle("Switch server", { exact: true }),
  );
  await menu
    .getByLabel("Search server names", { exact: true })
    .fill("Picker server 01");
  await menu
    .getByRole("menuitemradio", {
      name: "Picker server 01",
      exact: true,
      disabled: false,
    })
    .waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await monitor
    .getByRole("heading", { name: "Picker server 01", exact: true })
    .waitFor();
  assert.equal(
    await monitor
      .getByRole("tab", { name: "System resources", exact: true })
      .getAttribute("aria-selected"),
    "true",
  );
  assert(page.url().includes("hours=6"));
  await page.goto(origin + "/#/machines?monitor=" + bob.id);
  await monitor.getByRole("alert").waitFor();
  assert.equal(await monitor.getByRole("tab").count(), 0);
  assert.equal(
    await monitor.getByText("Private Bob", { exact: true }).count(),
    0,
  );
  await activateWithKeyboard(
    monitor.getByTitle("Switch server", { exact: true }),
  );
  await activateWithKeyboard(
    menu.getByRole("menuitemradio", { name: first.items[0].name, exact: true }),
  );
  await monitor
    .getByRole("heading", { name: first.items[0].name, exact: true })
    .waitFor();
  await assertAuditSurface(page);
  await context.close();
});
