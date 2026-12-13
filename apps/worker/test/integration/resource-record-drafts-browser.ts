import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("source and server records cancel and clear locally before an independent save", async (t) => {
  const origin = "http://127.0.0.1:18939";
  const f = await circleFixture(t, { runtime: true, origin });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en";
    for (const kind of ["sources", "machines"]) {
      const created = await f.request(
        "/" + kind,
        "alice",
        "POST",
        kind === "sources"
          ? {
              name: "Record source " + lang,
              kind: "manual",
              nodes: [
                {
                  name: "Node",
                  protocol: "ss",
                  server: "example.invalid",
                  port: 443,
                  password: "synthetic",
                  cipher: "aes-128-gcm",
                },
              ],
            }
          : { name: "Record server " + lang },
      );
      assert.equal(created.status, 201);
      const resource = await created.json(),
        path = `/${kind}/${resource.id}`;
      const read = async () => (await f.request(path, "alice")).json();
      const context = await spaContext(browser, f, origin, lang, "alice");
      const page = await context.newPage();
      const writes: string[] = [];
      page.on("request", (r: any) => {
        if (
          r.url().includes("/api/v1/") &&
          !["GET", "HEAD"].includes(r.method())
        )
          writes.push(new URL(r.url()).pathname);
      });
      await page.goto(
        origin + "/#" + path + (kind === "machines" ? "?tab=settings" : ""),
      );
      const cost = page.getByLabel(en ? "Monthly cost" : "月度成本", {
        exact: true,
      });
      const recordForm = page.locator("form").filter({ has: cost });
      const openEditor = async () => {
        if (kind === "machines")
          await page
            .getByRole("button", {
              name: en ? "Edit record" : "编辑记录",
              exact: true,
            })
            .click();
        else {
          const details = page.getByRole("button", {
            name: en ? "Monthly cost and traffic record" : "月度成本与流量记录",
            exact: true,
          });
          if ((await details.getAttribute("aria-expanded")) !== "true")
            await details.click();
        }
        await cost.waitFor();
      };
      await openEditor();
      await cost.fill("39");
      if (kind === "sources") {
        const details = page.getByRole("button", {
          name: en ? "Monthly cost and traffic record" : "月度成本与流量记录",
          exact: true,
        });
        await details.click();
        await details.click();
        assert.equal(await cost.inputValue(), "39");
      }
      const save = async () => {
        const response = page.waitForResponse(
          (r: any) =>
            r.url().endsWith(path + "/record") &&
            r.request().method() === "PUT",
        );
        await page
          .getByRole("button", {
            name: en ? "Save record" : "保存记录",
            exact: true,
          })
          .click();
        assert.equal((await response).status(), 200);
      };
      await save();
      if (kind === "machines") await openEditor();
      await page.waitForFunction(
        (input: HTMLInputElement) => input.value === "39",
        await cost.elementHandle(),
      );
      const saved = await read();
      assert.equal(saved.record.monthly_cost, 39);
      await cost.fill("99");
      await recordForm
        .getByRole("button", {
          name: en ? "Cancel changes" : "取消修改",
          exact: true,
        })
        .click();
      if (kind === "machines") await openEditor();
      await page.waitForFunction(
        (input: HTMLInputElement) => input.value === "39",
        await cost.elementHandle(),
      );
      assert.equal(await cost.inputValue(), "39");
      assert.equal((await read()).revision, saved.revision);
      const clear = page.getByRole("button", {
        name: en ? "Clear record" : "清空记录",
        exact: true,
      });
      await clear.click();
      assert.equal(await cost.inputValue(), "");
      assert.deepEqual((await read()).record, saved.record);
      assert.equal(writes.length, 1, "cancel and clear must not write");
      await save();
      const cleared = await read();
      assert.equal(cleared.record.monthly_cost, null);
      assert.equal(cleared.record.monthly_traffic_gb, null);
      assert.equal(cleared.record.notes, "");
      if (kind === "sources") {
        assert.deepEqual(cleared.sharing, saved.sharing);
        assert.deepEqual(cleared.nodes, saved.nodes);
        assert.equal(cleared.status, saved.status);
      }
      assert.deepEqual(writes, [
        "/api/v1" + path + "/record",
        "/api/v1" + path + "/record",
      ]);
      await context.close();
    }
  }
});
