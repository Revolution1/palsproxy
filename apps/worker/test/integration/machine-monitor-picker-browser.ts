import { activateWithKeyboard, assertAuditSurface, launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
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
  await page.goto(origin + "/#/machines?q=Missing");
  const monitor = page.getByRole("region", {
    name: "Monitor a server",
    exact: true,
  });
  await activateWithKeyboard(
    monitor.getByRole("button", { name: "Choose server", exact: true }),
  );
  const dialog = page.getByRole("dialog");
  await activateWithKeyboard(
    dialog.getByRole("button", { name: "Next page", exact: true }),
  );
  await activateWithKeyboard(
    dialog.getByRole("button", { name: target.name, exact: true }),
  );
  await monitor
    .getByRole("heading", { name: target.name, exact: true })
    .waitFor();
  assert(page.url().includes("q=Missing"));
  assert(page.url().includes("monitor=" + target.id));
  await page.reload();
  await monitor
    .getByRole("heading", { name: target.name, exact: true })
    .waitFor();
  await activateWithKeyboard(
    monitor.getByRole("tab", { name: "System resources", exact: true }),
  );
  await activateWithKeyboard(
    monitor.getByRole("button", { name: "Choose server", exact: true }),
  );
  await dialog
    .getByLabel("Search server names", { exact: true })
    .fill("Picker server 01");
  await activateWithKeyboard(
    dialog.getByRole("button", { name: "Search", exact: true }),
  );
  await activateWithKeyboard(
    dialog.getByRole("button", { name: "Picker server 01", exact: true }),
  );
  await monitor
    .getByRole("heading", { name: "Picker server 01", exact: true })
    .waitFor();
  assert.equal(
    await monitor
      .getByRole("tab", { name: "Traffic", exact: true })
      .getAttribute("aria-selected"),
    "true",
  );
  await page.goto(origin + "/#/machines?monitor=" + bob.id);
  await monitor.getByRole("alert").waitFor();
  assert.equal(await monitor.getByRole("tab").count(), 0);
  assert.equal(
    await monitor.getByText("Private Bob", { exact: true }).count(),
    0,
  );
  await activateWithKeyboard(
    monitor.getByRole("button", { name: "Choose server", exact: true }),
  );
  await activateWithKeyboard(
    dialog.getByRole("button", { name: first.items[0].name, exact: true }),
  );
  await monitor
    .getByRole("heading", { name: first.items[0].name, exact: true })
    .waitFor();
  await assertAuditSurface(page);
  await context.close();
});
