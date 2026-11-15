import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import type { Request as MiniflareRequest } from "miniflare";
import { circleFixture } from "../fixtures/circle.ts";
import { sharedManagedSource } from "../fixtures/managed-record.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
for (const mode of ["lost-response", "prepared-resume"])
  for (const lang of ["zh-CN", "en"])
    test(`DNS mutation ${mode} (${lang})`, async (t) => {
      const origin = "http://127.0.0.1:18901";
      let stored: any[] = [],
        writes = 0,
        deny = false;
      const f = await circleFixture(t, {
        runtime: true,
        origin,
        outboundService: async (request: MiniflareRequest) => {
          const url = new URL(request.url);
          assert.equal(url.origin, "https://api.cloudflare.com");
          if (deny)
            return Response.json(
              { success: false, errors: [{ message: "fixture unavailable" }] },
              { status: 403 },
            );
          if (url.pathname.endsWith("/batch")) {
            writes++;
            const changes = (await request.json()) as any;
            for (const r of changes.deletes ?? [])
              stored = stored.filter((x) => x.id !== r.id);
            for (const r of changes.patches ?? [])
              stored = stored.map((x) =>
                x.id === r.id ? { ...x, ...r, modified_on: String(writes) } : x,
              );
            for (const r of changes.posts ?? [])
              stored.push({
                ...r,
                id: String(stored.length + 1).repeat(32),
                modified_on: String(writes),
              });
            return Response.json(
              { success: false, errors: [{ message: "lost provider reply" }] },
              { status: 500 },
            );
          }
          const rows =
            url.searchParams.get("name.exact") === "example.invalid"
              ? stored
              : [];
          return Response.json({
            success: true,
            result: url.pathname.endsWith("/dns_records")
              ? rows
              : {
                  id: "a".repeat(32),
                  name: "example.invalid",
                  status: "active",
                  type: "full",
                },
            result_info: {
              page: 1,
              per_page: 100,
              count: rows.length,
              total_count: rows.length,
              total_pages: 1,
            },
          });
        },
      });
      const machine = await sharedManagedSource(f),
        node = (
          await (await f.request(`/machines/${machine}/nodes`, "alice")).json()
        ).items[0],
        base = `/machines/${machine}/nodes/${node.node_id}`;
      const connection = await (
        await f.request("/dns-connections", "alice", "POST", {
          name: "Personal DNS",
          provider: "cloudflare",
          zone_id: "a".repeat(32),
          zone_name: "example.invalid",
          names: ["example.invalid"],
          token: "browser-mutation-token-123456",
        })
      ).json();
      const preview = await (
        await f.request(base + "/dns-preview", "alice", "POST", {
          node_revision: node.revision,
          connection_id: connection.id,
          connection_revision: 1,
          ipv4: ["192.0.2.1"],
          ipv6: [],
          ttl: 300,
        })
      ).json();
      const create = await f.request(base + "/dns-operation", "alice", "POST", {
        preview_id: preview.id,
      });
      assert.equal(create.status, 200, await create.clone().text());
      const browser = await launchBrowser();
      t.after(() => browser.close());
      const context = await spaContext(browser, f, origin, lang),
        page = await context.newPage(),
        en = lang === "en";
      const requests: { key: string; body: string }[] = [];
      if (mode === "lost-response")
        await context.route(
          origin + "/api/v1" + base + "/dns-mutation",
          async (route: any) => {
            const req = route.request();
            requests.push({
              key: req.headers()["idempotency-key"],
              body: req.postData(),
            });
            if (requests.length !== 1) return route.fallback();
            const response = await f.dispatch(req.url(), {
              method: req.method(),
              headers: await req.allHeaders(),
              body: req.postData(),
            });
            assert.equal(response.status, 200, await response.clone().text());
            await route.abort("failed");
          },
        );
      await page.goto(origin + `/#${base}?tab=connection`);
      const bindings = page.getByRole("region", {
          name: en ? "DNS binding records" : "DNS 绑定记录",
          exact: true,
        }),
        status = page.getByRole("region", {
          name: en ? "DNS operation status" : "DNS 执行状态",
          exact: true,
        });
      await bindings
        .getByRole("button", {
          name: en ? "Update DNS records" : "更新解析",
          exact: true,
        })
        .click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("IPv4 · A", { exact: true }).fill("192.0.2.9");
      await dialog
        .getByRole("button", {
          name: en ? "Review changes" : "检查变更",
          exact: true,
        })
        .click();
      await dialog.getByText("192.0.2.1", { exact: true }).waitFor();
      await dialog.getByText("192.0.2.9", { exact: true }).waitFor();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          animations: "disabled",
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `dns-mutation-update-${mode}-${lang}.png`,
          ),
        });
      if (mode === "prepared-resume") deny = true;
      await dialog
        .getByRole("button", {
          name: en ? "Confirm change" : "确认执行变更",
          exact: true,
        })
        .click();
      if (mode === "lost-response") {
        await dialog
          .getByRole("button", {
            name: en ? "Retry original request" : "重试原请求",
            exact: true,
          })
          .click();
        assert.equal(requests[0].key, requests[1].key);
        assert.equal(requests[0].body, requests[1].body);
      } else {
        await dialog
          .getByRole("button", {
            name: en ? "Back and refresh" : "返回并刷新",
            exact: true,
          })
          .click();
        await dialog.waitFor({ state: "hidden" });
        deny = false;
        await status
          .getByRole("button", {
            name: en ? "Continue confirmation" : "继续确认",
            exact: true,
          })
          .click();
        await dialog.getByText("192.0.2.9", { exact: true }).waitFor();
        await dialog
          .getByRole("button", {
            name: en ? "Confirm change" : "确认执行变更",
            exact: true,
          })
          .click();
      }
      await dialog.waitFor({ state: "hidden" });
      await bindings.getByText("192.0.2.9", { exact: true }).waitFor();
      assert.equal(writes, 2);
      await bindings
        .getByRole("button", {
          name: en ? "Delete DNS records" : "删除解析",
          exact: true,
        })
        .click();
      await dialog
        .getByRole("button", {
          name: en ? "Review changes" : "检查变更",
          exact: true,
        })
        .click();
      await dialog.getByText("192.0.2.9", { exact: true }).waitFor();
      const confirm = dialog.getByRole("button", {
        name: en ? "Confirm change" : "确认执行变更",
        exact: true,
      });
      assert.equal(await confirm.isDisabled(), true);
      await dialog.getByRole("checkbox").check();
      assert.equal(await confirm.isEnabled(), true);
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          animations: "disabled",
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `dns-mutation-delete-${mode}-${lang}.png`,
          ),
        });
      await confirm.click();
      await dialog.waitFor({ state: "hidden" });
      await status
        .getByText(en ? "Deletion confirmed" : "删除已确认", { exact: true })
        .waitFor();
      await bindings
        .getByText(en ? "Latest DNS deletion" : "最近一次解析删除", {
          exact: true,
        })
        .waitFor();
      assert.equal(writes, 3);
      assert.equal(stored.length, 0);
      assert.equal(
        await bindings
          .getByRole("button", {
            name: en ? "Detach DNS binding" : "解除 DNS 绑定",
            exact: true,
          })
          .count(),
        0,
      );
      await page.reload();
      await status
        .getByText(en ? "Deletion confirmed" : "删除已确认", { exact: true })
        .waitFor();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await page.evaluate(() => {
        (document.activeElement as HTMLElement)?.blur();
        window.scrollTo(0, 0);
      });
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          animations: "disabled",
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `dns-mutation-result-${mode}-${lang}.png`,
          ),
          fullPage: true,
        });
      await context.close();
    });
