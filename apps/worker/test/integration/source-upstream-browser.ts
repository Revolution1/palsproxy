import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { Response, type Request } from "miniflare";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
import { unseal } from "../../src/crypto/secrets.ts";

test("write-only upstream form preserves drafts on failure and concurrent updates, keeps the old URL on failure, and never reveals stored URLs", async (t) => {
  const origin = "http://127.0.0.1:18804";
  let fetches = 0;
  const uri =
    "ss://" +
    btoa("aes-128-gcm:synthetic-upstream-browser") +
    "@edge.example.invalid:443#Synthetic%20upstream%20node";
  const f = await circleFixture(t, {
    runtime: true,
    origin,
    
    
    outboundService: async (req: Request) => {
      fetches++;
      const url = req.url;
      const fail = new URL(url).searchParams.get("token") === "bad";
      return new Response(
        fail ? "unavailable" : uri,
        { status: fail ? 422 : 200 },
      );
    },
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const lang of ["zh-CN", "en"]) {
    const en = lang === "en",
      originalURL = `https://upstream.example.invalid/sub?token=original-${lang}`;
    const made = await f.request("/sources", "alice", "POST", {
      name: "Upstream editor " + lang,
      kind: "subscription_url",
      url: originalURL,
    });
    assert.equal(made.status, 201);
    const source = await made.json(),
      context = await spaContext(browser, f, origin, lang),
      page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors: string[] = [];
    let puts = 0;
    page.on("pageerror", (e: Error) => errors.push(e.message));
    page.on("request", (req: any) => {
      if (req.method() === "PUT" && req.url().endsWith("/upstream")) puts++;
    });
    await page.goto(`${origin}/#/sources/${source.id}`);
    await page
      .getByText(en ? "Sync succeeded" : "同步成功", { exact: true })
      .waitFor();
    await page.getByRole("button", { name: en ? "More actions" : "更多操作", exact: true }).click();
    await page.getByRole("menuitem", {
        name: en ? "Replace upstream URL" : "更换上游链接",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog"),
      input = dialog.getByRole("textbox", {
        name: en ? "Upstream subscription URL" : "上游订阅链接",
        exact: true,
      }),
      save = dialog.getByRole("button", {
        name: en ? "Save" : "保存",
        exact: true,
      });
    assert.equal(await input.getAttribute("type"), "url");
    assert.equal(await input.inputValue(), "");
    assert.equal(await save.isDisabled(), true);
    await input.fill("http://invalid.example.invalid/sub");
    await save.click();
    assert.equal(await input.getAttribute("aria-invalid"), "true");
    assert.equal(puts, 0);
    const badURL = "https://upstream.example.invalid/sub?token=bad";
    await input.fill(badURL);
    await save.click();
    await dialog.locator('[role="alert"]').waitFor();
    assert.equal(await input.inputValue(), badURL);
    const storedURL = async () => {
      const remote = await f.db
        .prepare("SELECT sealed_url FROM source_remote WHERE source_id=?")
        .bind(source.id)
        .first<{ sealed_url: string }>();
      return unseal(
        f.env.DATA_ENCRYPTION_KEY,
        remote!.sealed_url,
        JSON.stringify(["source-url", source.id]),
      );
    };
    assert.equal(await storedURL(), originalURL);
    assert.equal(puts, 1);
    const current = await (
      await f.request(`/sources/${source.id}`, "alice")
    ).json();
    const externalURL = `https://upstream.example.invalid/sub?token=other-${lang}`;
    assert.equal(
      (
        await f.request(
          `/sources/${source.id}/upstream`,
          "alice",
          "PUT",
          { url: externalURL },
          { "If-Match": `"${current.revision}"` },
        )
      ).status,
      200,
    );
    const proposedURL = `https://upstream.example.invalid/sub?token=candidate-${lang}`;
    await input.fill(proposedURL);
    const before = fetches;
    await save.click();
    await dialog
      .getByText(
        en
          ? "This resource changed. Your draft is preserved."
          : "资源已有更新，草稿已保留",
        { exact: true },
      )
      .waitFor();
    assert.equal(await input.inputValue(), proposedURL);
    assert.equal(fetches, before);
    if (process.env.PALSPROXY_SCREENSHOT_DIR)
      await page.screenshot({
        path: resolve(
          process.env.PALSPROXY_SCREENSHOT_DIR,
          `source-upstream-recovery-${lang}.png`,
        ),
        fullPage: false,
      });
    await dialog
      .getByRole("button", {
        name: en ? "Review and keep draft" : "检查后保留草稿",
        exact: true,
      })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", {
        name: en ? "Review and keep draft" : "检查后保留草稿",
        exact: true,
      })
      .click();
    assert.equal(fetches, before);
    assert.equal(await dialog.locator('[data-slot="field-error"]').count(), 0);
    await save.click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await storedURL(), proposedURL);
    assert.equal(puts, 3);
    await page.getByRole("button", { name: en ? "More actions" : "更多操作", exact: true }).click();
    await page.getByRole("menuitem", {
        name: en ? "Replace upstream URL" : "更换上游链接",
        exact: true,
      })
      .click();
    assert.equal(await input.inputValue(), "");
    assert.equal(await save.isDisabled(), true);
    await dialog
      .getByRole("button", { name: en ? "Cancel" : "取消", exact: true })
      .click();
    assert.equal(puts, 3);
    assert.ok(!(await page.locator("main").innerText()).includes(proposedURL));
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.deepEqual(errors, []);
    await context.close();
  }
});
