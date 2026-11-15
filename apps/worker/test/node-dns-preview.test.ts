import type { Request as MiniflareRequest } from "miniflare";
import { NodeConfigService } from "../src/services/node-configs.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { sharedManagedSource } from "./fixtures/managed-record.ts";
import { NodeDNSPreviewsService } from "../src/services/node-dns-previews.ts";
import { DNSConnectionsService } from "../src/services/dns-connections.ts";
import { digest } from "../src/services/setup.ts";
const token = "fixture-cloudflare-token-123456789";
async function fixture(t: Parameters<typeof circleFixture>[0]) {
  const f = await circleFixture(t, {
    runtime: true,
    outboundService: async (request: MiniflareRequest) => {
      assert.equal(new URL(request.url).origin, "https://api.cloudflare.com");
      assert.equal(request.method, "GET");
      const url = new URL(request.url);
      if (url.pathname.endsWith("/dns_records"))
        return Response.json({
          success: true,
          result: [],
          result_info: {
            page: 1,
            per_page: 100,
            count: 0,
            total_count: 0,
            total_pages: 1,
          },
        });
      return Response.json({
        success: true,
        result: {
          id: "a".repeat(32),
          name: "example.invalid",
          status: "active",
          type: "full",
        },
      });
    },
  });
  const machine = await sharedManagedSource(f);
  const node = (
    await (await f.request(`/machines/${machine}/nodes`, "alice")).json()
  ).items[0];
  const p = {
    id: f.ids.alice,
    kind: "session" as const,
    role: "member" as const,
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: Math.floor(Date.now() / 1000),
  };
  const connection = await new DNSConnectionsService(f.env, p).create(
    {
      name: "DNS",
      provider: "cloudflare",
      zone_id: "a".repeat(32),
      zone_name: "example.invalid",
      names: ["example.invalid"],
      token,
    },
    "preview-connection-create",
  );
  const input = {
    node_revision: node.revision,
    connection_id: connection.id,
    connection_revision: 1,
    ipv4: ["192.0.2.1"],
    ipv6: [],
    ttl: 300,
  };
  const provider = {
    authoritySnapshot: async () => ({
      state: "eligible" as const,
      fingerprint: "a".repeat(64),
      conflicts: [],
    }),
    records: async () => [],
  };
  return {
    f,
    machine,
    node,
    p,
    connection,
    input,
    provider,
    path: `/machines/${machine}/nodes/${node.node_id}/dns-preview`,
  };
}
test("initial DNS preview stores safe intent, reads through HTTP, never writes provider, and expires on rotation", async (t) => {
  const { f, machine, node, p, connection, input, provider, path } =
    await fixture(t);
  let reads = 0;
  const service = new NodeDNSPreviewsService(f.env, p, (grant) => {
    assert.equal(grant.token, token);
    reads++;
    return provider;
  });
  const preview = await service.preview(machine, node.node_id, input);
  assert.equal(preview.state, "changes");
  assert.equal(preview.changes.length, 1);
  assert.equal(preview.changes[0].after.proxied, false);
  assert(!JSON.stringify(preview).includes(token));
  assert(!JSON.stringify(preview).includes("fingerprint"));
  const saved = (await f.db
    .prepare("SELECT * FROM node_dns_previews")
    .first()) as any;
  assert.equal(JSON.parse(saved.intent).connection_id, connection.id);
  assert(saved.records_fingerprint);
  assert(saved.authority_fingerprint);
  assert(!JSON.stringify(saved).includes(token));
  assert.deepEqual(await (await f.request(path, "alice")).json(), preview);
  assert.equal((await f.request(path, "bob")).status, 404);
  assert.equal((await f.request(path, "owner")).status, 404);
  assert.equal(
    (await f.request(path, "alice", "POST", { ...input, managed: [] })).status,
    400,
  );
  assert.equal(
    (await f.request(path, "alice", "POST", { ...input, node_revision: 999 }))
      .status,
    409,
  );
  assert.equal(reads, 1);
  const doc = await (await f.request("/openapi.json", "alice")).json();
  // Public discovery and contracts must expose the safe preview, not execution.
  const op = doc.paths?.["/api/v1/machines/{id}/nodes/{nodeId}/dns-preview"];
  assert(op.post.responses["200"]);
  assert.deepEqual(op.post["x-required-scopes"], [
    "machines:read",
    "machines:write",
    "dns:write",
  ]);
  assert.equal(
    op.post.requestBody.content["application/json"].schema.additionalProperties,
    false,
  );
  await new DNSConnectionsService(f.env, p).rotate(
    connection.id,
    1,
    { token: "rotated-preview-token-123456789" },
    "rotate-preview-token",
  );
  assert.equal((await f.request(path, "alice")).status, 409);
  await assert.rejects(() => service.preview(machine, node.node_id, input), {
    code: "revision_conflict",
  });
  assert.equal(reads, 1);
});
test("preview rechecks authority after external reads and rejects stale node, grant and Key access", async (t) => {
  const { f, machine, node, p, input, provider, path } = await fixture(t);
  const key = await f.createKey(
    "alice",
    ["machines:read", "machines:write", "dns:read", "dns:write"],
    {
      ...f.policy,
      machines: { existing_ids: [machine], allow_create: false },
      dns_connections: {
        existing_ids: [input.connection_id],
        allow_create: false,
      },
    },
  );
  const kp = { ...p, kind: "key" as const, hash: await digest(key.token) };
  const service = new NodeDNSPreviewsService(f.env, kp, () => ({
    ...provider,
    records: async () => {
      await f.db
        .prepare("UPDATE api_keys SET scopes=? WHERE token_hash=?")
        .bind('["machines:read","dns:read"]', kp.hash)
        .run();
      return [];
    },
  }));
  await assert.rejects(() => service.preview(machine, node.node_id, input), {
    code: "revision_conflict",
  });
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) AS n FROM node_dns_previews")
      .first("n"),
    0,
  );
  const stable = new NodeDNSPreviewsService(f.env, p, () => provider);
  await stable.preview(machine, node.node_id, input);
  await f.db.prepare("UPDATE node_dns_previews SET expires_at=0").run();
  assert.equal((await f.request(path, "alice")).status, 409);
  const changing = new NodeDNSPreviewsService(f.env, p, () => ({
    ...provider,
    records: async () => {
      await f.db
        .prepare(
          "UPDATE dns_connections SET status='revoked',token_sealed=NULL,revision=revision+1 WHERE id=?",
        )
        .bind(input.connection_id)
        .run();
      return [];
    },
  }));
  await assert.rejects(() => changing.preview(machine, node.node_id, input), {
    code: "revision_conflict",
  });
  assert.equal((await f.request(path, "alice")).status, 404);
});
test("preview exposes record conflicts without adopting existing addresses or reading beyond blocked delegation", async (t) => {
  const { f, machine, node, p, input, provider } = await fixture(t);
  const conflict = new NodeDNSPreviewsService(f.env, p, () => ({
    ...provider,
    records: async () => [
      {
        id: "b".repeat(32),
        name: "example.invalid",
        type: "A",
        content: "192.0.2.1",
        ttl: 300,
        proxied: false,
        version: "v1",
      },
    ],
  }));
  const result = await conflict.preview(machine, node.node_id, input);
  assert.equal(result.state, "blocked");
  assert.deepEqual(result.changes, []);
  assert.equal(result.conflicts[0].reason, "external_record");
  const blocked = new NodeDNSPreviewsService(f.env, p, () => ({
    authoritySnapshot: async () => ({
      state: "blocked",
      reason: "unsupported_zone",
    }),
    records: async () => {
      throw Error("must not read");
    },
  }));
  const second = await blocked.preview(machine, node.node_id, input);
  assert.equal(second.state, "blocked");
  assert.equal(second.conflicts[0].reason, "unsupported_zone");
  assert.notEqual(result.id, second.id);
  assert.equal((await blocked.read(machine, node.node_id)).id, second.id);
});

test("actual Worker preview HTTP reads provider and enforces machine plus DNS grants", async (t) => {
  const { f, machine, node, input, path, p } = await fixture(t);
  const response = await f.request(path, "alice", "POST", input);
  assert.equal(response.status, 200, await response.clone().text());
  const preview = await response.json();
  assert.equal(preview.state, "changes");
  assert.deepEqual(await (await f.request(path, "alice")).json(), preview);
  const key = await f.createKey(
    "alice",
    ["machines:read", "machines:write", "dns:read", "dns:write"],
    {
      ...f.policy,
      machines: { existing_ids: [machine], allow_create: false },
      dns_connections: { existing_ids: [], allow_create: false },
    },
  );
  const headers = { Authorization: "Bearer " + key.token };
  assert.equal(
    (await f.request(path, "unknown", "POST", input, headers)).status,
    409,
  );
  assert.equal(
    (await f.request(path, "unknown", "GET", undefined, headers)).status,
    404,
  );
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.dns_connections.existing_ids',json(?)) WHERE token_hash=?",
    )
    .bind(JSON.stringify([input.connection_id]), await digest(key.token))
    .run();
  assert.equal(
    (await f.request(path, "unknown", "POST", input, headers)).status,
    200,
  );
  const nodes = new NodeConfigService(f.env, p);
  const current = await nodes.get(machine, node.node_id);
  await nodes.update(machine, node.node_id, current.machine_revision, {
    name: node.name,
    settings: node.settings,
    member_ids: node.member_ids,
    node_revision: node.revision,
  });
  assert.equal((await f.request(path, "alice")).status, 409);
});

test("a slower older preview cannot replace a newer preview", async (t) => {
  const { f, machine, node, p, input, provider } = await fixture(t);
  let signalRead!: () => void, resume!: () => void;
  const entered = new Promise<void>((resolve) => (signalRead = resolve));
  const released = new Promise<void>((resolve) => (resume = resolve));
  const slow = new NodeDNSPreviewsService(f.env, p, () => ({
    ...provider,
    records: async () => {
      signalRead();
      await released;
      return [];
    },
  }));
  const old = slow.preview(machine, node.node_id, input);
  const rejection = assert.rejects(old, { code: "revision_conflict" });
  await entered;
  try {
    const newer = new NodeDNSPreviewsService(f.env, p, () => provider);
    const saved = await newer.preview(machine, node.node_id, {
      ...input,
      ipv4: ["192.0.2.2"],
    });
    resume();
    await rejection;
    assert.equal((await newer.read(machine, node.node_id)).id, saved.id);
  } finally {
    resume();
  }
});
