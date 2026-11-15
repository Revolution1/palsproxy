import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("unconfirmed subscription creation retries the original request and opens its only saved result", async (t) => {
  const origin = "http://127.0.0.1:18836";
  const f = await circleFixture(t, { runtime: true, origin, ipMode: "local" });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Recovery source",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic",
        },
      ],
    })
  ).json();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const language of ["zh-CN", "en"]) {
    const en = language === "en";
    const context = await spaContext(browser, f, origin, language);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    let savedId = "";
    const requests: { input: unknown; key: string }[] = [];
    await page.route(origin + "/api/v1/subscriptions", async (route: any) => {
      const request = route.request();
      if (request.method() !== "POST") return route.fallback();
      const headers = await request.allHeaders();
      requests.push({
        input: request.postDataJSON(),
        key: headers["idempotency-key"],
      });
      if (requests.length > 1) return route.fallback();
      const response = await f.dispatch(request.url(), {
        method: "POST",
        headers,
        body: request.postData(),
      });
      assert.equal(response.status, 201);
      savedId = (await response.json()).id;
      await route.abort("failed");
    });
    await page.goto(origin + "/#/subscriptions/new?source=" + source.id);
    const name = page.getByRole("textbox", {
      name: en ? "Subscription name" : "订阅名称",
      exact: true,
    });
    await name.fill("Recovery " + language);
    await page
      .getByRole("button", {
        name: en ? "Create subscription" : "创建订阅",
        exact: true,
      })
      .click();
    const retry = page.getByRole("button", {
      name: en ? "Retry the same request" : "重试同一请求",
      exact: true,
    });
    await retry.waitFor();
    assert.equal(await name.isDisabled(), true);
    assert.equal(await name.inputValue(), "Recovery " + language);
    await page.getByRole("button", {
      name: en ? "Advanced options" : "高级选项", exact: true,
    }).click();
    for (const label of en ? ["Choose template", "Choose script"] : ["选择模板", "选择脚本"]) {
      assert.equal(await page.getByRole("button", { name: label, exact: true }).isDisabled(), true);
    }
    assert.equal(
      await page
        .getByRole("button", {
          name: en ? "Add source" : "添加来源",
          exact: true,
        })
        .isDisabled(),
      true,
    );
    assert.equal(
      await page
        .getByRole("button", { name: en ? "Cancel" : "取消", exact: true })
        .isDisabled(),
      false,
    );
    await page.getByRole("alert").waitFor();
    const before = await (await f.request("/subscriptions", "alice")).json();
    assert.equal(
      before.items.filter((item: any) => item.name === "Recovery " + language)
        .length,
      1,
    );
    await retry.scrollIntoViewIfNeeded();
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `subscription-create-unconfirmed-${language}.png`,
        ),
        animations: "disabled",
      });
    await retry.click();
    await page.waitForURL(origin + "/#/subscriptions/" + savedId);
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[0], requests[1]);
    const after = await (await f.request("/subscriptions", "alice")).json();
    assert.equal(
      after.items.filter((item: any) => item.name === "Recovery " + language)
        .length,
      1,
    );
    assert.equal(
      (await (await f.request(`/subscriptions/${savedId}`, "alice")).json())
        .revision,
      1,
    );
    const link = await (
      await f.request(`/subscriptions/${savedId}/link`, "alice")
    ).json();
    assert.equal(
      (await f.dispatch(link.url, { method: "GET", headers: {} })).status,
      200,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.waitForLoadState("networkidle");
    await context.close();
  }
});
