import type { Request as MiniflareRequest } from "miniflare";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { sharedManagedSource } from "./fixtures/managed-record.ts";
test("DNS mutation API exposes safe previews, pins actions and replays update/delete without duplicate provider writes", async (t) => {
  let records: any[] = [],
    writes = 0,
    deny = false;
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
        const changes = (await request.json()) as any;
        for (const x of changes.deletes ?? [])
          records = records.filter((r) => r.id !== x.id);
        for (const x of changes.patches ?? [])
          records = records.map((r) =>
            r.id === x.id ? { ...r, ...x, modified_on: String(writes) } : r,
          );
        for (const x of changes.posts ?? [])
          records.push({
            ...x,
            id: String(records.length + 1).repeat(32),
            modified_on: String(writes),
          });
        return Response.json(
          { success: false, errors: [{ message: "lost reply" }] },
          { status: 500 },
        );
      }
      const result = url.pathname.endsWith("/dns_records")
        ? url.searchParams.get("name.exact") === "example.invalid"
          ? records
          : []
        : {
            id: "a".repeat(32),
            name: "example.invalid",
            status: "active",
            type: "full",
          };
      return Response.json({
        success: true,
        result,
        result_info: {
          page: 1,
          per_page: 100,
          count: Array.isArray(result) ? result.length : 0,
          total_count: Array.isArray(result) ? result.length : 0,
          total_pages: 1,
        },
      });
    },
  });
  const machine = await sharedManagedSource(f);
  const node = (
    await (await f.request(`/machines/${machine}/nodes`, "alice")).json()
  ).items[0];
  const base = `/machines/${machine}/nodes/${node.node_id}`;
  const connection = await (
    await f.request("/dns-connections", "alice", "POST", {
      name: "API DNS",
      provider: "cloudflare",
      zone_id: "a".repeat(32),
      zone_name: "example.invalid",
      names: ["example.invalid"],
      token: "api-fixture-token-123456789",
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
  const created = await f.request(base + "/dns-operation", "alice", "POST", {
    preview_id: preview.id,
  });
  assert.equal(created.status, 200, await created.clone().text());
  assert.equal(writes, 1);
  let binding = (await (await f.request(base + "/dns-binding", "alice")).json())
    .active;
  const input = {
    action: "update",
    node_revision: node.revision,
    connection_id: connection.id,
    connection_revision: 1,
    binding_operation_id: binding.operation_id,
    binding_revision: binding.revision,
    ipv4: ["192.0.2.9"],
    ipv6: [],
    ttl: 600,
  };
  const response = await f.request(
    base + "/dns-mutation-preview",
    "alice",
    "POST",
    input,
  );
  assert.equal(response.status, 200, await response.clone().text());
  const update = await response.json();
  assert.equal(update.changes[0].action, "update");
  assert.equal(update.changes[0].before.content, "192.0.2.1");
  assert.equal(update.changes[0].after.content, "192.0.2.9");
  for (const row of [update.changes[0].before, update.changes[0].after]) {
    assert(!("id" in row));
    assert(!("version" in row));
  }
  assert.equal(update.consumed, false);
  assert.deepEqual(
    await (await f.request(base + "/dns-mutation-preview", "alice")).json(),
    update,
  );
  assert.equal(
    (await f.request(base + "/dns-mutation-preview", "bob")).status,
    404,
  );
  const noConnection = await f.createKey(
    "alice",
    ["machines:read", "dns:read"],
    {
      ...f.policy,
      machines: { existing_ids: [machine], allow_create: false },
      dns_connections: { existing_ids: [], allow_create: false },
    },
  );
  assert.equal(
    (await f.request(base + "/dns-mutation-preview", noConnection.token))
      .status,
    404,
  );
  assert.equal(
    (
      await f.request(base + "/dns-mutation", "alice", "POST", {
        preview_id: update.id,
        action: "delete",
        acknowledge_dns_deletion: true,
      })
    ).status,
    409,
  );
  const request = { preview_id: update.id, action: "update" },
    headers = { "Idempotency-Key": "update-dns-api-replay" };
  const updated = await f.request(
    base + "/dns-mutation",
    "alice",
    "POST",
    request,
    headers,
  );
  assert.equal(updated.status, 200, await updated.clone().text());
  const operation = await updated.json();
  assert.equal(operation.kind, "update");
  assert.equal(operation.state, "confirmed");
  assert.equal(writes, 2);
  const replay = await (
    await f.request(base + "/dns-mutation", "alice", "POST", request, headers)
  ).json();
  assert.equal(replay.id, operation.id);
  assert.equal(writes, 2);
  assert.equal(
    (await f.request(base + "/dns-mutation-preview", "alice")).status,
    409,
  );
  binding = (await (await f.request(base + "/dns-binding", "alice")).json())
    .active;
  const deletionInput = {
    action: "delete",
    node_revision: node.revision,
    connection_id: connection.id,
    connection_revision: 1,
    binding_operation_id: binding.operation_id,
    binding_revision: binding.revision,
  };
  const deletion = await (
    await f.request(
      base + "/dns-mutation-preview",
      "alice",
      "POST",
      deletionInput,
    )
  ).json();
  assert.equal(deletion.changes[0].action, "delete");
  assert.equal(
    (
      await f.request(base + "/dns-mutation", "alice", "POST", {
        preview_id: deletion.id,
        action: "delete",
      })
    ).status,
    400,
  );
  assert.equal(writes, 2);
  // Provider is unavailable before submission: prepared preview remains readable,
  // and cancellation is still safe without a provider write.
  deny = true;
  const blocked = await f.request(base + "/dns-mutation", "alice", "POST", {
    preview_id: deletion.id,
    action: "delete",
    acknowledge_dns_deletion: true,
  });
  assert.equal(blocked.status, 503);
  const prepared = (
    await (await f.request(base + "/dns-operation", "alice")).json()
  ).operation;
  assert.equal(prepared.state, "prepared");
  const used = await f.request(base + "/dns-mutation-preview", "alice");
  assert.equal(used.status, 200);
  assert.equal((await used.json()).consumed, true);
  assert.equal(
    (
      await f.request(
        base + `/dns-operation/${prepared.id}/cancel`,
        "alice",
        "POST",
        {},
        { "If-Match": JSON.stringify(String(prepared.revision)) },
      )
    ).status,
    200,
  );
  deny = false;
  const fresh = await (
    await f.request(
      base + "/dns-mutation-preview",
      "alice",
      "POST",
      deletionInput,
    )
  ).json();
  const deleteBody = {
      preview_id: fresh.id,
      action: "delete",
      acknowledge_dns_deletion: true,
    },
    deleteHeaders = { "Idempotency-Key": "delete-dns-api-replay" };
  const removed = await f.request(
    base + "/dns-mutation",
    "alice",
    "POST",
    deleteBody,
    deleteHeaders,
  );
  assert.equal(removed.status, 200, await removed.clone().text());
  assert.equal((await removed.json()).state, "confirmed");
  assert.equal(writes, 3);
  assert.equal(
    (
      await f.request(
        base + "/dns-mutation",
        "alice",
        "POST",
        deleteBody,
        deleteHeaders,
      )
    ).status,
    200,
  );
  assert.equal(writes, 3);
  const final = await (await f.request(base + "/dns-binding", "alice")).json();
  assert.equal(final.active, null);
  assert.equal(final.latest_detached.reason, "deleted");
  const spec = await (await f.request("/openapi.json", "alice")).json();
  const path = `/api/v1/machines/{id}/nodes/{nodeId}/dns-mutation`;
  assert.equal(spec.paths[path].post.operationId, "confirmNodeDNSMutation");
  assert(
    spec.paths[path].post.parameters.some(
      (p: any) => p.name === "Idempotency-Key" && p.required,
    ),
  );
  assert(spec.components.schemas.DNSMutationPreview);
});
