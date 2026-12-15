import {activateWithKeyboard,assertAuditSurface} from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import type { Request as MiniflareRequest } from "miniflare";
import { circleFixture } from "../fixtures/circle.ts";
import { sharedManagedSource } from "../fixtures/managed-record.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";
for (const mode of [
  "manual-detach",
  "deleted-records",
  "lost-response",
  "cancel-prepared",
  "recover-records",
  "replacement-access",
])
  for (const lang of ["zh-CN", "en"])
    test(`DNS operation ${mode} (${lang})`, async (t) => {
      const origin = "http://127.0.0.1:18901";
      let stored: any[] = [],
        writes = 0,
        deny = false,
        visible = !["recover-records", "replacement-access"].includes(mode);
      const f = await circleFixture(t, {
        runtime: true,
        origin,
        outboundService: async (request: MiniflareRequest) => {
          const url = new URL(request.url);
          assert.equal(url.origin, "https://api.cloudflare.com");
          if (deny)
            return Response.json(
              { success: false, errors: [{ message: "fixture denied" }] },
              { status: 403 },
            );
          if (url.pathname.endsWith("/batch")) {
            writes++;
            stored = ((await request.json()) as any).posts.map((r: any) => ({
              ...r,
              id: "b".repeat(32),
            }));
            return Response.json(
              { success: false, errors: [{ message: "lost response" }] },
              { status: 500 },
            );
          }
          return Response.json({
            success: true,
            result: url.pathname.endsWith("/dns_records")
              ? visible
                ? stored
                : []
              : {
                  id: "a".repeat(32),
                  name: "example.invalid",
                  status: "active",
                  type: "full",
                },
            result_info: {
              page: 1,
              per_page: 100,
              count: stored.length,
              total_count: stored.length,
              total_pages: 1,
            },
          });
        },
      });
      const machine = await sharedManagedSource(f),
        node = (
          await (
            await f.request("/machines/" + machine + "/nodes", "alice")
          ).json()
        ).items[0];
      const connection = await (
        await f.request("/dns-connections", "alice", "POST", {
          name: "Personal DNS",
          provider: "cloudflare",
          zone_id: "a".repeat(32),
          zone_name: "example.invalid",
          names: ["example.invalid"],
          token: "browser-operation-token-123456789",
        })
      ).json();
      const base = `/machines/${machine}/nodes/${node.node_id}`;
      const preview = await f.request(base + "/dns-preview", "alice", "POST", {
        node_revision: node.revision,
        connection_id: connection.id,
        connection_revision: 1,
        ipv4: ["192.0.2.1"],
        ipv6: [],
        ttl: 300,
      });
      assert.equal(preview.status, 200, await preview.clone().text());
      const browser = await launchBrowser();
      t.after(() => browser.close());
      const context = await spaContext(browser, f, origin, lang),
        page = await context.newPage(),
        en = lang === "en";
      await page.goto(origin + `/#${base}?tab=connection`);
      const region = page.getByRole("region", {
        name: en ? "DNS operation status" : "DNS 执行状态",
        exact: true,
      });
      await activateWithKeyboard(region
        .getByRole("button", {
          name: en ? "Confirm DNS changes" : "确认 DNS 变更",
          exact: true,
        }));
      const dialog = page.getByRole("dialog");
      await dialog.getByText("192.0.2.1", { exact: true }).waitFor();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `dns-operation-confirm-${mode}-${lang}.png`,
          ),
        });
      if (mode === "cancel-prepared") {
        deny = true;
        await activateWithKeyboard(dialog
          .getByRole("button", {
            name: en ? "Confirm and write DNS" : "确认并写入 DNS",
            exact: true,
          }));
        await activateWithKeyboard(dialog
          .getByRole("button", {
            name: en ? "Back and refresh" : "返回并刷新",
            exact: true,
          }));
        await dialog.waitFor({ state: "hidden" });
        await region
          .getByText(en ? "Awaiting submission" : "等待提交", { exact: true })
          .waitFor();
        await activateWithKeyboard(region
          .getByRole("button", {
            name: en ? "Cancel unsubmitted operation" : "取消未提交操作",
            exact: true,
          }));
        await activateWithKeyboard(dialog
          .getByRole("button", {
            name: en ? "Confirm cancellation" : "确认取消",
            exact: true,
          }));
        await dialog.waitFor({ state: "hidden" });
        await region
          .getByText(en ? "Cancelled" : "已取消", { exact: true })
          .waitFor();
        assert.equal(writes, 0);
        assert.equal(
          await region
            .getByRole("button", {
              name: en ? "Confirm DNS changes" : "确认 DNS 变更",
              exact: true,
            })
            .count(),
          0,
        );
        await page.reload();
        await region
          .getByText(en ? "Cancelled" : "已取消", { exact: true })
          .waitFor();
        await assertAuditSurface(page);await context.close();
        return;
      }
      if (mode === "manual-detach" || mode === "deleted-records") {
        await activateWithKeyboard(dialog
          .getByRole("button", {
            name: en ? "Confirm and write DNS" : "确认并写入 DNS",
            exact: true,
          }));
        await dialog.waitFor({ state: "hidden" });
        await region
          .getByText(en ? "Records confirmed" : "记录已确认", { exact: true })
          .waitFor();
        const bindings = page.getByRole("region", {
          name: en ? "DNS binding records" : "DNS 绑定记录",
          exact: true,
        });
        if (mode === "deleted-records") {
          const { digest } = await import("../../src/services/setup.ts");
          const { DNSMutationPreviewsService } =
            await import("../../src/services/dns-mutation-previews.ts");
          const { DNSMutationOperationsRepository } =
            await import("../../src/repositories/dns-mutation-operations.ts");
          const p = {
            id: f.ids.alice,
            kind: "session" as const,
            role: "member" as const,
            hash: await digest(f.cookies.alice.split("=")[1]),
            created_at: Math.floor(Date.now() / 1000),
          };
          const binding = await f.db
            .prepare("SELECT * FROM node_domain_bindings WHERE node_id=?")
            .bind(node.node_id)
            .first<any>();
          const preview = await new DNSMutationPreviewsService(
            f.env,
            p,
            () => ({
              authoritySnapshot: async () => ({
                state: "eligible",
                fingerprint: "a".repeat(64),
                conflicts: [],
              }),
              records: async () => JSON.parse(binding.records),
            }),
          ).preview(machine, node.node_id, {
            action: "delete",
            node_revision: node.revision,
            connection_id: connection.id,
            connection_revision: 1,
            binding_operation_id: binding.operation_id,
            binding_revision: binding.revision,
          });
          const repo = new DNSMutationOperationsRepository(f.env.DB);
          const op = await repo.prepareMutation(
            p,
            machine,
            node.node_id,
            preview.id,
          );
          await repo.claimSubmission(p, op.id, 1, {
            authorityFingerprint: op.authority_fingerprint,
            recordsFingerprint: op.records_fingerprint,
          });
          await repo.completeMutation(p, op.id, 2, []);
          await page.reload();
          await region
            .getByText(en ? "Deletion confirmed" : "删除已确认", {
              exact: true,
            })
            .waitFor();
          await bindings
            .getByText(en ? "Latest DNS deletion" : "最近一次解析删除", {
              exact: true,
            })
            .waitFor();
          await bindings
            .getByText(
              en ? /Provider read-back confirmed/ : /已在服务商回读中确认/,
            )
            .waitFor();
          assert.equal(
            await bindings
              .getByRole("button", {
                name: en ? "Detach DNS binding" : "解除 DNS 绑定",
                exact: true,
              })
              .count(),
            0,
          );
          assert(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          );
          assert.equal(
            await region
              .getByRole("button", {
                name: en ? "Confirm DNS changes" : "确认 DNS 变更",
                exact: true,
              })
              .count(),
            0,
          );
          await bindings.scrollIntoViewIfNeeded();
          if (process.env.PALSPROXY_SCREENSHOT_DIR)
            await bindings.screenshot({
              path: resolve(
                process.env.PALSPROXY_SCREENSHOT_DIR,
                `dns-deleted-history-${lang}.png`,
              ),
            });
          await page.evaluate(() => {
            (document.activeElement as HTMLElement)?.blur();
            window.scrollTo(0, 0);
          });
          if (process.env.PALSPROXY_SCREENSHOT_DIR)
            await page.screenshot({
              path: resolve(
                process.env.PALSPROXY_SCREENSHOT_DIR,
                `dns-deleted-page-${lang}.png`,
              ),
              fullPage: true,
            });
          await assertAuditSurface(page);await context.close();
          return;
        }
        await activateWithKeyboard(bindings
          .getByRole("button", {
            name: en ? "Detach DNS binding" : "解除 DNS 绑定",
            exact: true,
          }));
        await dialog.getByText("192.0.2.1", { exact: true }).waitFor();
        if (process.env.PALSPROXY_SCREENSHOT_DIR)
          await page.screenshot({
            path: resolve(
              process.env.PALSPROXY_SCREENSHOT_DIR,
              `dns-detach-confirm-${lang}.png`,
            ),
          });
        const requests: any[] = [],
          detachURL = origin + "/api/v1" + base + "/dns-binding/detach";
        await page.route(detachURL, async (route: any) => {
          const request = route.request(),
            headers = await request.allHeaders();
          requests.push({
            key: headers["idempotency-key"],
            body: request.postData(),
          });
          const response = await f.dispatch(request.url(), {
            method: "POST",
            headers,
            body: request.postData(),
          });
          assert.equal(response.status, 200);
          if (requests.length === 1) return route.abort("failed");
          return route.fulfill({
            status: response.status,
            headers: Object.fromEntries(response.headers),
            body: Buffer.from(await response.arrayBuffer()),
          });
        });
        await activateWithKeyboard(dialog
          .getByRole("button", {
            name: en ? "Detach and keep records" : "解绑并保留记录",
            exact: true,
          }));
        await activateWithKeyboard(dialog
          .getByRole("button", {
            name: en ? "Retry original detach" : "重试原解绑请求",
            exact: true,
          }));
        await dialog.waitFor({ state: "hidden" });
        assert.equal(requests.length, 2);
        assert.deepEqual(requests[0], requests[1]);
        assert.equal(writes, 1);
        assert.equal(stored.length, 1);
        await bindings
          .getByText(en ? "Latest detached binding" : "最近一次解绑", {
            exact: true,
          })
          .waitFor();
        await page.reload();
        await bindings.getByText("192.0.2.1", { exact: true }).waitFor();
        await bindings.scrollIntoViewIfNeeded();
        if (process.env.PALSPROXY_SCREENSHOT_DIR)
          await page.screenshot({
            path: resolve(
              process.env.PALSPROXY_SCREENSHOT_DIR,
              `dns-detach-history-${lang}.png`,
            ),
          });
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        // Retained provider records are not adopted. A new binding needs a fresh preview.
        await activateWithKeyboard(page
          .getByRole("button", {
            name: en ? "View my connections" : "查看我的授权",
            exact: true,
          }));
        const card = page.getByRole("article", {
          name: "Personal DNS",
          exact: true,
        });
        for (const remaining of [true, false]) {
          if (!remaining) stored = [];
          await activateWithKeyboard(card
            .getByRole("button", {
              name: en ? "Preview DNS changes" : "预览 DNS 变更",
              exact: true,
            }));
          await dialog
            .getByLabel("IPv4 · A", { exact: true })
            .fill("192.0.2.1");
          await activateWithKeyboard(dialog
            .getByRole("button", {
              name: en ? "Preview DNS changes" : "预览 DNS 变更",
              exact: true,
            }));
          await dialog.waitFor({ state: "hidden" });
          if (remaining) {
            await page
              .getByText(en ? "Conflicts found" : "存在冲突", { exact: true })
              .waitFor();
            assert.equal(
              await region
                .getByRole("button", {
                  name: en ? "Confirm DNS changes" : "确认 DNS 变更",
                  exact: true,
                })
                .count(),
              0,
            );
          }
        }
        await activateWithKeyboard(region
          .getByRole("button", {
            name: en ? "Confirm DNS changes" : "确认 DNS 变更",
            exact: true,
          }));
        await activateWithKeyboard(dialog
          .getByRole("button", {
            name: en ? "Confirm and write DNS" : "确认并写入 DNS",
            exact: true,
          }));
        await dialog.waitFor({ state: "hidden" });
        await bindings
          .getByText(en ? "Active binding" : "活动绑定", { exact: true })
          .waitFor();
        assert.equal(writes, 2);
        await assertAuditSurface(page);await context.close();
        return;
      }
      if (["recover-records", "replacement-access"].includes(mode)) {
        await activateWithKeyboard(dialog
          .getByRole("button", {
            name: en ? "Confirm and write DNS" : "确认并写入 DNS",
            exact: true,
          }));
        await dialog.waitFor({ state: "hidden" });
        await region
          .getByText(en ? "Result unconfirmed" : "结果尚未确认", {
            exact: true,
          })
          .waitFor();
        assert.equal(writes, 1);
        const current = await (await f.request(base, "alice")).json();
        const changed = await f.request(
          base,
          "alice",
          "PUT",
          {
            node_revision: current.node.revision,
            name: current.node.name,
            settings: {
              ...current.node.settings,
              server: "new.example.invalid",
            },
          },
          { "If-Match": JSON.stringify(String(current.machine_revision)) },
        );
        assert.equal(changed.status, 200, await changed.clone().text());
        await page.reload();
        await region
          .getByText(
            en
              ? "The node configuration changed. This checks the original domain and records only; it does not write DNS again or overwrite the current node configuration."
              : "节点配置已变化。此处仅核对原操作的域名和记录，不会再次写入 DNS 或覆盖当前节点配置。",
            { exact: true },
          )
          .waitFor();
        if (process.env.PALSPROXY_SCREENSHOT_DIR)
          await region.screenshot({
            path: resolve(
              process.env.PALSPROXY_SCREENSHOT_DIR,
              `dns-version-recovery-${mode}-${lang}.png`,
            ),
            animations: "disabled",
          });
        visible = true;
        if (mode === "replacement-access") {
          await activateWithKeyboard(page
            .getByRole("button", {
              name: en ? "Archive endpoint" : "归档入口",
              exact: true,
            }));
          await dialog
            .getByText(
              en
                ? "This endpoint has an unfinished DNS operation. Cancel an unsubmitted operation or reconcile a submitted result before archiving."
                : "此入口仍有未完成的 DNS 操作。请先取消尚未提交的操作，或核对已提交结果，再归档。",
              { exact: true },
            )
            .waitFor();
          assert(
            await dialog
              .getByRole("button", {
                name: en ? "Archive endpoint" : "归档入口",
                exact: true,
              })
              .isDisabled(),
          );
          if (process.env.PALSPROXY_SCREENSHOT_DIR)
            await page.screenshot({
              path: resolve(
                process.env.PALSPROXY_SCREENSHOT_DIR,
                `node-archive-dns-pending-${lang}.png`,
              ),
            });
          await activateWithKeyboard(dialog
            .getByRole("button", { name: en ? "Cancel" : "取消", exact: true }));
          await dialog.waitFor({ state: "hidden" });

          const replaced = await f.request(
            "/dns-connections",
            "alice",
            "POST",
            {
              name: "Recovery DNS",
              provider: "cloudflare",
              zone_id: "a".repeat(32),
              zone_name: "example.invalid",
              names: ["example.invalid"],
              token: "recovery-browser-access-123456789",
            },
          );
          assert.equal(replaced.status, 201);
          assert.equal(
            (
              await f.request(
                "/dns-connections/" + connection.id + "/revoke",
                "alice",
                "POST",
                {},
                { "If-Match": '"1"' },
              )
            ).status,
            200,
          );
          await page.reload();
          await region
            .getByText(en ? "Result unconfirmed" : "结果尚未确认", {
              exact: true,
            })
            .waitFor();
          await activateWithKeyboard(page
            .getByRole("button", {
              name: en ? "View my connections" : "查看我的授权",
              exact: true,
            }));
          await activateWithKeyboard(page
            .getByRole("article", { name: "Recovery DNS", exact: true })
            .getByRole("button", {
              name: en ? "Check with this connection" : "使用此授权核对",
              exact: true,
            }));
          await dialog
            .getByRole("button", {
              name: en ? "Check original operation" : "核对原操作",
              exact: true,
            })
            .waitFor();
          assert(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          );
          if (process.env.PALSPROXY_SCREENSHOT_DIR)
            await page.screenshot({
              path: resolve(
                process.env.PALSPROXY_SCREENSHOT_DIR,
                `dns-recovery-access-${lang}.png`,
              ),
            });
          await activateWithKeyboard(dialog
            .getByRole("button", {
              name: en ? "Check original operation" : "核对原操作",
              exact: true,
            }));
          await dialog.waitFor({ state: "hidden" });
        } else
          await activateWithKeyboard(region
            .getByRole("button", {
              name: en ? "Check provider records" : "核对服务商记录",
              exact: true,
            }));
        await region
          .getByText(en ? "Records confirmed" : "记录已确认", { exact: true })
          .waitFor();
        assert.equal(writes, 1);
        if (mode === "replacement-access") {
          await activateWithKeyboard(page
            .getByRole("button", {
              name: en ? "Archive endpoint" : "归档入口",
              exact: true,
            }));
          const checkbox = dialog.getByRole("checkbox", {
            name: en
              ? "I understand that archiving does not delete DNS records"
              : "我知道归档不会删除 DNS 记录",
            exact: true,
          });
          await checkbox.waitFor();
          assert(
            await dialog
              .getByRole("button", {
                name: en ? "Archive endpoint" : "归档入口",
                exact: true,
              })
              .isDisabled(),
          );
          if (process.env.PALSPROXY_SCREENSHOT_DIR)
            await page.screenshot({
              path: resolve(
                process.env.PALSPROXY_SCREENSHOT_DIR,
                `node-archive-dns-retained-${lang}.png`,
              ),
            });
          await checkbox.check();
          await activateWithKeyboard(dialog
            .getByRole("button", {
              name: en ? "Archive endpoint" : "归档入口",
              exact: true,
            }));
          await dialog.waitFor({ state: "hidden" });
          await page
            .getByText(
              en
                ? "Archived endpoints retain settings and usage history. The remote listener stops after the Agent syncs."
                : "归档后保留历史配置和用量。远端停止时间取决于 Agent 同步进度。",
              { exact: true },
            )
            .waitFor();
          assert.equal(
            await f.db
              .prepare(
                "SELECT COUNT(*) AS n FROM node_domain_bindings WHERE node_id=?",
              )
              .bind(node.node_id)
              .first("n"),
            0,
          );
          assert.equal(
            await f.db
              .prepare(
                "SELECT COUNT(*) AS n FROM node_domain_binding_history WHERE node_id=?",
              )
              .bind(node.node_id)
              .first("n"),
            1,
          );
          assert.equal(writes, 1);
          await activateWithKeyboard(page
            .getByRole("tab", {
              name: en ? "Connection & certificate" : "连接与证书",
              exact: true,
            }));
          const bindingRegion = page.getByRole("region", {
            name: en ? "DNS binding records" : "DNS 绑定记录",
            exact: true,
          });
          await bindingRegion
            .getByText(en ? "Latest detached binding" : "最近一次解绑", {
              exact: true,
            })
            .waitFor();
          await bindingRegion.getByText("192.0.2.1", { exact: true }).waitFor();
          await page.reload();
          await bindingRegion.getByText("192.0.2.1", { exact: true }).waitFor();
          await bindingRegion.scrollIntoViewIfNeeded();
          if (process.env.PALSPROXY_SCREENSHOT_DIR)
            await page.screenshot({
              path: resolve(
                process.env.PALSPROXY_SCREENSHOT_DIR,
                `dns-binding-history-${lang}.png`,
              ),
            });
          const bindingURL = origin + "/api/v1" + base + "/dns-binding";
          await page.route(bindingURL, (route: any) =>
            route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({
                error: { code: "upstream_unavailable", message: "unavailable" },
              }),
            }),
          );
          await activateWithKeyboard(bindingRegion
            .getByRole("button", { name: en ? "Refresh" : "刷新", exact: true }));
          await bindingRegion.getByRole("alert").waitFor();
          assert.equal(
            await bindingRegion.getByText("192.0.2.1", { exact: true }).count(),
            0,
          );
          await page.unroute(bindingURL);
          await activateWithKeyboard(bindingRegion
            .getByRole("button", {
              name: en ? "Check again" : "重新检查",
              exact: true,
            }));
          await bindingRegion.getByText("192.0.2.1", { exact: true }).waitFor();
          assert(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          );
        }
        await assertAuditSurface(page);await context.close();
        return;
      }
      let submissions = 0;
      const url = origin + "/api/v1" + base + "/dns-operation";
      await page.route(url, async (route: any) => {
        const request = route.request();
        if (request.method() !== "POST") return route.fallback();
        submissions++;
        const result = await f.dispatch(request.url(), {
          method: "POST",
          headers: await request.allHeaders(),
          body: request.postData(),
        });
        assert.equal(result.status, 200);
        assert.equal((await result.json()).state, "confirmed");
        await route.abort("failed");
      });
      await activateWithKeyboard(dialog
        .getByRole("button", {
          name: en ? "Confirm and write DNS" : "确认并写入 DNS",
          exact: true,
        }));
      await activateWithKeyboard(dialog
        .getByRole("button", {
          name: en ? "Read operation result" : "读取操作结果",
          exact: true,
        }));
      await dialog.waitFor({ state: "hidden" });
      await region
        .getByText(en ? "Records confirmed" : "记录已确认", { exact: true })
        .waitFor();
      assert.equal(writes, 1);
      assert.equal(submissions, 1);
      await page.reload();
      await region
        .getByText(en ? "Records confirmed" : "记录已确认", { exact: true })
        .waitFor();
      await region.scrollIntoViewIfNeeded();
      if (process.env.PALSPROXY_SCREENSHOT_DIR)
        await page.screenshot({
          path: resolve(
            process.env.PALSPROXY_SCREENSHOT_DIR,
            `dns-operation-result-${lang}.png`,
          ),
        });
      await page.unroute(url);
      await page.route(url, (route: any) =>
        route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "upstream_unavailable", message: "unavailable" },
          }),
        }),
      );
      await activateWithKeyboard(region
        .getByRole("button", { name: en ? "Refresh" : "刷新", exact: true }));
      await region.getByRole("alert").waitFor();
      assert.equal(
        await region
          .getByText(en ? "Records confirmed" : "记录已确认", { exact: true })
          .count(),
        0,
      );
      await page.unroute(url);
      await activateWithKeyboard(region
        .getByRole("button", {
          name: en ? "Check again" : "重新检查",
          exact: true,
        }));
      await region
        .getByText(en ? "Records confirmed" : "记录已确认", { exact: true })
        .waitFor();
      assert.equal(writes, 1);
      await assertAuditSurface(page);await context.close();
    });
