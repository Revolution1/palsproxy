import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { Request as MiniflareRequest } from "miniflare";
import { circleFixture } from "./fixtures/circle.ts";
import { sharedManagedSource } from "./fixtures/managed-record.ts";
import { digest } from "../src/services/setup.ts";
async function fixture(t: Parameters<typeof circleFixture>[0]) {
  let stored: any[] = [],
    writes = 0,
    deny = false,
    hidden = false;
  const f = await circleFixture(t, {
    runtime: true,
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
        const input = (await request.json()) as any;
        stored = input.posts.map((row: any) => ({
          ...row,
          id: "b".repeat(32),
        }));
        return Response.json(
          { success: false, errors: [{ message: "fixture lost reply" }] },
          { status: 500 },
        );
      }
      return Response.json({
        success: true,
        result: url.pathname.endsWith("/dns_records")
          ? hidden
            ? []
            : stored
          : {
              id: "a".repeat(32),
              name: "example.invalid",
              status: "active",
              type: "full",
            },
        result_info: {
          page: 1,
          per_page: 100,
          count: hidden ? 0 : stored.length,
          total_count: hidden ? 0 : stored.length,
          total_pages: 1,
        },
      });
    },
  });
  const machine = await sharedManagedSource(f),
    node = (
      await (await f.request(`/machines/${machine}/nodes`, "alice")).json()
    ).items[0];
  const connection = await (
    await f.request("/dns-connections", "alice", "POST", {
      name: "API DNS",
      provider: "cloudflare",
      zone_id: "a".repeat(32),
      zone_name: "example.invalid",
      names: ["example.invalid"],
      token: "api-operation-fixture-token-123456789",
    })
  ).json();
  const base = `/machines/${machine}/nodes/${node.node_id}`;
  const response = await f.request(base + "/dns-preview", "alice", "POST", {
    node_revision: node.revision,
    connection_id: connection.id,
    connection_revision: 1,
    ipv4: ["192.0.2.1"],
    ipv6: [],
    ttl: 300,
  });
  assert.equal(response.status, 200, await response.clone().text());
  return {
    f,
    machine,
    node,
    connection,
    preview: await response.json(),
    path: base + "/dns-operation",
    writes: () => writes,
    hide: (value: boolean) => {
      hidden = value;
    },
    deny: () => (deny = true),
  };
}
test("DNS confirmation API commits one receipt and one provider write, exposes safe status and survives lost responses", async (t) => {
  const { f, machine, node, preview, path, writes } = await fixture(t),
    key = "confirm-dns-api-request-01",
    headers = { "Idempotency-Key": key };
  assert.deepEqual(await (await f.request(path, "alice")).json(), {
    operation: null,
  });
  const response = await f.request(
    path,
    "alice",
    "POST",
    { preview_id: preview.id },
    headers,
  );
  assert.equal(response.status, 200, await response.clone().text());
  const op = await response.json();
  assert.equal(op.state, "confirmed");
  assert.equal(op.confirmed_record_count, 1);
  assert.equal(writes(), 1);
  for (const field of [
    "preview",
    "intent",
    "records",
    "owner_id",
    "zone_id",
    "authority_fingerprint",
    "records_fingerprint",
  ])
    assert.equal(Object.hasOwn(op, field), false);
  assert(!JSON.stringify(op).includes("api-operation-fixture-token"));
  assert.deepEqual(
    await (
      await f.request(
        path,
        "alice",
        "POST",
        { preview_id: preview.id },
        headers,
      )
    ).json(),
    op,
  );
  assert.equal(writes(), 1);
  assert.deepEqual(await (await f.request(path, "alice")).json(), {
    operation: op,
  });
  assert.equal((await f.request(path, "bob")).status, 404);
  assert.equal((await f.request(path, "owner")).status, 404);
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "POST",
        { preview_id: crypto.randomUUID() },
        headers,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await f.request(path, "alice", "POST", {
        preview_id: preview.id,
        records: [],
      })
    ).status,
    400,
  );
  const retry = await f.request(
    path + `/${op.id}/retry`,
    "alice",
    "POST",
    {},
    { "If-Match": `"${op.revision}"` },
  );
  assert.equal(retry.status, 200);
  assert.equal(writes(), 1);
  assert.equal(
    (await f.request(path + `/${op.id}/retry`, "alice", "POST", {})).status,
    400,
  );
  assert.equal(
    (
      await f.request(
        path + `/${op.id}/cancel`,
        "alice",
        "POST",
        {},
        { "If-Match": `"${op.revision}"` },
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await f.request(
        `/machines/${machine}/nodes/${crypto.randomUUID()}/dns-operation/${op.id}/retry`,
        "alice",
        "POST",
        {},
        { "If-Match": `"${op.revision}"` },
      )
    ).status,
    404,
  );
  const before = (
    await f.db.prepare("SELECT * FROM operation_receipts ORDER BY id").all()
  ).results;
  assert(
    before.some(
      (r: any) =>
        r.resource_kind === "dns_operation" &&
        r.response_json === null &&
        r.response_sealed,
    ),
  );
  const migration = await readFile(
    new URL(
      "../../../packages/database/migrations/0070_dns_operation_receipts.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const sql of migration
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean))
    await f.db.prepare(sql).run();
  assert.deepEqual(
    (await f.db.prepare("SELECT * FROM operation_receipts ORDER BY id").all())
      .results,
    before,
  );
  const api = await (await f.request("/openapi.json", "alice")).json(),
    route = api.paths["/api/v1/machines/{id}/nodes/{nodeId}/dns-operation"];
  assert(route.post.responses["200"]);
  assert(
    route.post.parameters.some(
      (p: any) => p.name === "Idempotency-Key" && p.required,
    ),
  );
  assert.deepEqual(route.post["x-required-scopes"], [
    "machines:read",
    "machines:write",
    "dns:write",
  ]);
  assert(
    api.paths[
      "/api/v1/machines/{id}/nodes/{nodeId}/dns-operation/{operationId}/retry"
    ].post.parameters.some((p: any) => p.name === "If-Match" && p.required),
  );
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) AS n FROM node_domain_bindings WHERE node_id=?")
      .bind(node.node_id)
      .first("n"),
    1,
  );
});
test("prepared DNS operations remain discoverable after provider errors, cancel idempotently and reject revoked Key replays", async (t) => {
  const { f, machine, connection, preview, path, writes, deny } =
    await fixture(t);
  const key = await f.createKey(
    "alice",
    ["machines:read", "machines:write", "dns:read", "dns:write"],
    {
      ...f.policy,
      machines: { existing_ids: [machine], allow_create: false },
      dns_connections: { existing_ids: [connection.id], allow_create: false },
    },
  );
  const headers = {
    Authorization: "Bearer " + key.token,
    "Idempotency-Key": "prepared-dns-confirm-01",
  };
  deny();
  const response = await f.request(
    path,
    "unknown",
    "POST",
    { preview_id: preview.id },
    headers,
  );
  assert.equal(response.status, 503, await response.clone().text());
  const { operation: op } = await (
    await f.request(path, "unknown", "GET", undefined, headers)
  ).json();
  assert.equal(op.state, "prepared");
  assert.equal(writes(), 0);
  const cancelHeaders = {
    ...headers,
    "Idempotency-Key": "prepared-dns-cancel-01",
    "If-Match": `"${op.revision}"`,
  };
  const cancelPath = path + `/${op.id}/cancel`;
  assert.equal(
    (await f.request(cancelPath, "unknown", "POST", {}, cancelHeaders)).status,
    200,
  );
  assert.equal(
    (await f.request(cancelPath, "unknown", "POST", {}, cancelHeaders)).status,
    200,
  );
  assert.equal(
    (
      await (
        await f.request(
          path,
          "unknown",
          "POST",
          { preview_id: preview.id },
          headers,
        )
      ).json()
    ).state,
    "cancelled",
  );
  assert.equal(writes(), 0);
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.dns_connections.existing_ids',json('[]')) WHERE token_hash=?",
    )
    .bind(await digest(key.token))
    .run();
  assert.equal(
    (
      await f.request(
        path,
        "unknown",
        "POST",
        { preview_id: preview.id },
        headers,
      )
    ).status,
    409,
  );
  assert.deepEqual(
    await (await f.request(path, "unknown", "GET", undefined, headers)).json(),
    { operation: null },
  );
  assert.equal(writes(), 0);
});

test("concurrent confirmations share one durable operation and never repeat the external batch", async (t) => {
  const { f, preview, path, writes } = await fixture(t),
    headers = { "Idempotency-Key": "concurrent-dns-confirm-01" };
  const replies = await Promise.all([
    f.request(path, "alice", "POST", { preview_id: preview.id }, headers),
    f.request(path, "alice", "POST", { preview_id: preview.id }, headers),
  ]);
  assert(replies.some((r) => r.status === 200));
  assert(replies.every((r) => [200, 409].includes(r.status)));
  let { operation: op } = await (await f.request(path, "alice")).json();
  if (op.state !== "confirmed") {
    const reply = await f.request(
      path + `/${op.id}/retry`,
      "alice",
      "POST",
      {},
      { "If-Match": `"${op.revision}"` },
    );
    assert.equal(reply.status, 200, await reply.clone().text());
    op = await reply.json();
  }
  assert.equal(op.state, "confirmed");
  assert.equal(writes(), 1);
  assert.equal(
    await f.db.prepare("SELECT COUNT(*) AS n FROM dns_operations").first("n"),
    1,
  );
  assert.equal(
    await f.db
      .prepare(
        "SELECT COUNT(*) AS n FROM operation_receipts WHERE resource_kind='dns_operation'",
      )
      .first("n"),
    1,
  );
  assert.equal(
    (
      await f.request(path, "alice", "POST", {
        preview_id: preview.id,
        unexpected: "x".repeat(5000),
      })
    ).status,
    413,
  );
});

test("explicit DNS recovery accepts rotated or replacement grants without repeating a write", async (t) => {
  const { f, machine, node, connection, preview, path, writes, hide } =
    await fixture(t);
  hide(true);
  let response = await f.request(path, "alice", "POST", {
    preview_id: preview.id,
  });
  assert.equal(response.status, 200, await response.clone().text());
  let op = await response.json();
  assert.equal(op.state, "unconfirmed");
  assert.equal(writes(), 1);
  response = await f.request(
    "/dns-connections/" + connection.id + "/credential",
    "alice",
    "PUT",
    { token: "replacement-rotated-token-123456789" },
    { "If-Match": '"1"' },
  );
  assert.equal(response.status, 200);
  response = await f.request(
    path + "/" + op.id + "/retry",
    "alice",
    "POST",
    {},
    { "If-Match": '"' + op.revision + '"' },
  );
  assert.equal(response.status, 409);
  const recover = path + "/" + op.id + "/recover";
  response = await f.request(
    recover,
    "alice",
    "POST",
    { connection_id: connection.id, connection_revision: 2 },
    { "If-Match": '"' + op.revision + '"' },
  );
  assert.equal(response.status, 200, await response.clone().text());
  op = await response.json();
  assert.equal(op.state, "unconfirmed");
  const replacement = await (
    await f.request("/dns-connections", "alice", "POST", {
      name: "Recovery access",
      provider: "cloudflare",
      zone_id: "a".repeat(32),
      zone_name: "example.invalid",
      names: ["example.invalid"],
      token: "replacement-access-token-123456789",
    })
  ).json();
  const input = { connection_id: replacement.id, connection_revision: 1 },
    headers = { "If-Match": '"' + op.revision + '"' };
  assert.equal(
    (await f.request(recover, "bob", "POST", input, headers)).status,
    404,
  );
  assert.equal((await f.request(recover, "alice", "POST", input)).status, 400);
  assert.equal(
    (
      await f.request(
        recover,
        "alice",
        "POST",
        { ...input, records: [] },
        headers,
      )
    ).status,
    400,
  );
  const key = await f.createKey(
    "alice",
    ["machines:read", "machines:write", "dns:write"],
    {
      ...f.policy,
      machines: { existing_ids: [machine], allow_create: false },
      dns_connections: { existing_ids: [connection.id], allow_create: false },
    },
  );
  assert.equal(
    (await f.request(recover, key.token, "POST", input, headers)).status,
    409,
  );
  response = await f.request(
    "/dns-connections/" + connection.id + "/revoke",
    "alice",
    "POST",
    {},
    { "If-Match": '"2"' },
  );
  assert.equal(response.status, 200);
  hide(false);
  response = await f.request(recover, "alice", "POST", input, headers);
  assert.equal(response.status, 200, await response.clone().text());
  const done = await response.json();
  assert.equal(done.state, "confirmed");
  assert.equal(done.connection_id, connection.id);
  assert.equal(done.connection_revision, 1);
  assert.equal(writes(), 1);
  assert.equal(
    await f.db
      .prepare("SELECT connection_id FROM node_domain_bindings WHERE node_id=?")
      .bind(node.node_id)
      .first("connection_id"),
    replacement.id,
  );
  assert.equal(
    (await f.request(recover, "alice", "POST", input, headers)).status,
    409,
  );
  assert.equal(writes(), 1);
  const spec = await (await f.request("/openapi.json", "alice")).json();
  const route =
    spec.paths[
      "/api/v1/machines/{id}/nodes/{nodeId}/dns-operation/{operationId}/recover"
    ].post;
  assert.equal(route.operationId, "recoverNodeDNSOperation");
  assert(
    route.parameters.some((p: any) => p.name === "If-Match" && p.required),
  );
});
