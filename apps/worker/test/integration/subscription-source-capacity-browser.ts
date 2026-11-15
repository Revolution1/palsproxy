import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("source capacity stays editable across filters and external additions require explicit review", async (t) => {
  for (const language of ["zh-CN", "en"]) {
    await t.test(language, async (t) => {
      const en = language === "en";
      const origin = "http://127.0.0.1:18835";
      const f = await circleFixture(t, {
        runtime: true,
        origin,
        ipMode: "local",
      });
      const sources: { id: string; name: string }[] = [];
      for (let index = 0; index < 51; index++) {
        const response = await f.request("/sources", "alice", "POST", {
          name: `Capacity source ${String(index + 1).padStart(2, "0")}`,
          kind: "manual",
          nodes: [
            {
              name: "Node",
              protocol: "ss",
              server: "example.invalid",
              port: 443,
              cipher: "aes-128-gcm",
              password: "synthetic-capacity",
            },
          ],
        });
        assert.equal(response.status, 201);
        sources.push(await response.json());
      }
      const browser = await launchBrowser();
      t.after(() => browser.close());
      const oversized = await f.request("/subscriptions", "alice", "POST", {
        name: "Over capacity",
        target: "clash-meta",
        inputs: sources.map((source) => ({
          source_id: source.id,
          required: false,
          selector: { mode: "all" },
        })),
      });
      assert.equal(oversized.status, 400);
      assert.equal(
        (await f.db
          .prepare("SELECT COUNT(*) AS count FROM subscriptions")
          .first())!.count,
        0,
      );

      const context = await spaContext(browser, f, origin, language);
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      let writes = 0;
      page.on("request", (request: any) => {
        if (
          ["POST", "PUT"].includes(request.method()) &&
          /\/subscriptions(?:\/[a-f0-9-]+)?$/.test(request.url())
        )
          writes++;
      });
      await page.goto(
        origin +
          "/#/subscriptions/new?sources=" +
          sources
            .slice(0, 50)
            .map((source) => source.id)
            .join(","),
      );
      const picker = page.getByRole("region", {
        name: en ? "Choose sources" : "选择来源",
        exact: true,
      });
      const search = picker.getByRole("textbox");
      await picker
        .getByText(en ? "50 / 50 sources selected" : "已选 50 / 50 个来源", {
          exact: true,
        })
        .waitFor();
      assert.equal(
        await picker
          .getByRole("button", {
            name: en ? "Add source" : "添加来源",
            exact: true,
          })
          .isDisabled(),
        true,
      );
      await search.fill(sources[50].name);
      const extra = picker.getByRole("checkbox", {
        name: new RegExp(sources[50].name),
        disabled: true,
      });
      await extra.waitFor();
      assert.equal(writes, 0);
      await search.fill(sources[0].name);
      await picker
        .getByRole("checkbox", {
          name: new RegExp(sources[0].name),
          disabled: false,
        })
        .click();
      await search.fill(sources[50].name);
      await picker
        .getByRole("checkbox", {
          name: new RegExp(sources[50].name),
          disabled: false,
        })
        .click();
      await page
        .getByRole("textbox", {
          name: en ? "Subscription name" : "订阅名称",
          exact: true,
        })
        .fill("Capacity " + language);
      await page
        .getByRole("button", {
          name: en ? "Create subscription" : "创建订阅",
          exact: true,
        })
        .click();
      await page.waitForURL(/#\/subscriptions\/[a-f0-9-]+$/);
      assert.equal(writes, 1);
      const id = page.url().split("/subscriptions/")[1];
      const path = `/subscriptions/${id}`;
      const link = await (await f.request(path + "/link", "alice")).json();
      await page.goto(
        origin +
          `/#/subscriptions/${id}?tab=inputs&edit=1&addSource=${sources[0].id}`,
      );
      await picker
        .getByText(en ? "51 / 50 sources selected" : "已选 51 / 50 个来源", {
          exact: true,
        })
        .waitFor();
      await page
        .getByRole("button", {
          name: en ? "Save changes" : "保存修改",
          exact: true,
        })
        .click();
      assert.equal(writes, 1);
      assert.equal((await (await f.request(path, "alice")).json()).revision, 1);
      await picker.getByRole("heading").scrollIntoViewIfNeeded();
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `subscription-source-capacity-${language}.png`,
          ),
          animations: "disabled",
        });
      await search.fill(sources[0].name);
      await picker
        .getByRole("checkbox", {
          name: new RegExp(sources[0].name),
          disabled: false,
        })
        .click();
      await page
        .getByRole("button", {
          name: en ? "Save changes" : "保存修改",
          exact: true,
        })
        .click();
      await page.waitForURL((url: URL) => !url.hash.includes("edit=1"));
      const saved = await (await f.request(path, "alice")).json();
      assert.equal(saved.inputs.length, 50);
      assert.equal(
        saved.inputs.some((input: any) => input.source_id === sources[0].id),
        false,
      );
      assert.equal(
        saved.inputs.some((input: any) => input.source_id === sources[50].id),
        true,
      );
      const finalLink = await f.request(path + "/link", "alice");
      assert.equal(
        finalLink.status,
        200,
        finalLink.status === 200 ? "ok" : await finalLink.clone().text(),
      );
      assert.equal((await finalLink.json()).url, link.url);
      assert.equal(writes, 2);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await page.waitForLoadState("networkidle");
      await context.close();
    });
  }
});
