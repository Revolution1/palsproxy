import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { sharedManagedSource } from "./fixtures/managed-record.ts";
import { digest } from "../src/services/setup.ts";
import { DNSConnectionsService } from "../src/services/dns-connections.ts";
import { NodeDNSPreviewsService } from "../src/services/node-dns-previews.ts";
import { NodeConfigService } from "../src/services/node-configs.ts";
import { DNSOperationsRepository } from "../src/repositories/dns-operations.ts";
async function fixture(t: Parameters<typeof circleFixture>[0]) {
  const f = await circleFixture(t, { runtime: true }),
    p = {
      id: f.ids.alice,
      kind: "session" as const,
      role: "member" as const,
      hash: await digest(f.cookies.alice.split("=")[1]),
      created_at: Math.floor(Date.now() / 1000),
    };
  const connection = await new DNSConnectionsService(f.env, p).create(
    {
      name: "DNS operations",
      provider: "cloudflare",
      zone_id: "a".repeat(32),
      zone_name: "example.invalid",
      names: ["example.invalid"],
      token: "operation-fixture-token-123456789",
    },
    "operation-dns-create",
  );
  const nodes = [];
  for (let i = 0; i < 2; i++) {
    const machine = await sharedManagedSource(f),
      { node } = await new NodeConfigService(f.env, p).get(
        machine,
        (await (await f.request(`/machines/${machine}/nodes`, "alice")).json())
          .items[0].node_id,
      );
    const preview = await new NodeDNSPreviewsService(f.env, p, () => ({
      authoritySnapshot: async () => ({
        state: "eligible",
        fingerprint: "a".repeat(64),
        conflicts: [],
      }),
      records: async () => [],
    })).preview(machine, node.node_id, {
      node_revision: node.revision,
      connection_id: connection.id,
      connection_revision: 1,
      ipv4: ["192.0.2.1"],
      ipv6: [],
      ttl: 300,
    });
    nodes.push({ machine, node, preview });
  }
  return {
    f,
    p,
    connection,
    nodes,
    repo: new DNSOperationsRepository(f.env.DB),
  };
}
test("durable DNS operations serialize a domain, claim once, retain unknown locks and atomically bind confirmed records", async (t) => {
  const { f, p, nodes, repo } = await fixture(t),
    [a, b] = nodes;
  const op = await repo.prepare(p, a.machine, a.node.node_id, a.preview.id);
  const evidence = {
    authorityFingerprint: op.authority_fingerprint,
    recordsFingerprint: op.records_fingerprint,
  };
  assert.equal(op.state, "prepared");
  assert(!JSON.stringify(op).includes("operation-fixture-token"));
  await assert.rejects(
    () => repo.prepare(p, b.machine, b.node.node_id, b.preview.id),
    { code: "revision_conflict" },
  );
  await assert.rejects(
    () =>
      repo.claimSubmission(p, op.id, 1, {
        ...evidence,
        recordsFingerprint: "changed",
      }),
    { code: "revision_conflict" },
  );
  const claims = await Promise.allSettled([
    repo.claimSubmission(p, op.id, 1, {
      authorityFingerprint: op.authority_fingerprint,
      recordsFingerprint: op.records_fingerprint,
    }),
    repo.claimSubmission(p, op.id, 1, {
      authorityFingerprint: op.authority_fingerprint,
      recordsFingerprint: op.records_fingerprint,
    }),
  ]);
  assert.equal(claims.filter((r) => r.status === "fulfilled").length, 1);
  await assert.rejects(() => repo.cancelPrepared(p, op.id, 2), {
    code: "revision_conflict",
  });
  await repo.observe(p, op.id, 2, "unconfirmed");
  const restarted = new DNSOperationsRepository(f.env.DB);
  assert.equal((await restarted.operation(p, op.id)).state, "unconfirmed");
  await assert.rejects(() => restarted.claimSubmission(p, op.id, 3, evidence), {
    code: "revision_conflict",
  });
  await assert.rejects(
    () => repo.prepare(p, b.machine, b.node.node_id, b.preview.id),
    { code: "revision_conflict" },
  );
  const records = a.preview.changes.map((change, i) => ({
    ...change.after,
    id: String(i + 1).repeat(32),
    version: "provider-confirmed-version",
  }));
  await assert.rejects(
    () =>
      restarted.completeConfirmed(p, op.id, 3, [
        { ...records[0], content: "192.0.2.9" },
      ]),
    { code: "revision_conflict" },
  );
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) AS n FROM node_domain_bindings")
      .first("n"),
    0,
  );
  await restarted.completeConfirmed(p, op.id, 3, records);
  const binding = (await f.db
    .prepare("SELECT * FROM node_domain_bindings WHERE node_id=?")
    .bind(a.node.node_id)
    .first()) as any;
  assert.equal(binding.operation_id, op.id);
  assert.equal(binding.owner_id, p.id);
  assert.deepEqual(JSON.parse(binding.records), records);
  assert.equal((await repo.operation(p, op.id)).state, "confirmed");
  await assert.rejects(
    () => repo.prepare(p, b.machine, b.node.node_id, b.preview.id),
    { code: "revision_conflict" },
  );
  await assert.rejects(() => repo.completeConfirmed(p, op.id, 4, records), {
    code: "revision_conflict",
  });
  await assert.rejects(
    () =>
      f.db
        .prepare(
          "UPDATE dns_operations SET state='prepared',revision=revision+1 WHERE id=?",
        )
        .bind(op.id)
        .run(),
    /invalid DNS operation transition/,
  );
  await assert.rejects(
    () =>
      f.db
        .prepare(
          "UPDATE dns_operations SET name='other.invalid',revision=revision+1 WHERE id=?",
        )
        .bind(op.id)
        .run(),
    /immutable DNS operation intent/,
  );
});
test("only unsubmitted operations can cancel after configuration changes; stale preview or Key authority never claims a write", async (t) => {
  const { f, p, nodes, connection, repo } = await fixture(t),
    [a, b] = nodes;
  const op = await repo.prepare(p, a.machine, a.node.node_id, a.preview.id);
  const service = new NodeConfigService(f.env, p),
    current = await service.get(a.machine, a.node.node_id);
  await service.update(a.machine, a.node.node_id, current.machine_revision, {
    node_revision: a.node.revision,
    name: a.node.name,
    settings: a.node.settings,
    member_ids: a.node.member_ids,
  });
  await assert.rejects(
    () =>
      repo.claimSubmission(p, op.id, 1, {
        authorityFingerprint: op.authority_fingerprint,
        recordsFingerprint: op.records_fingerprint,
      }),
    {
      code: "revision_conflict",
    },
  );
  await repo.cancelPrepared(p, op.id, 1);
  assert.equal((await repo.operation(p, op.id)).state, "cancelled");
  const key = await f.createKey(
    "alice",
    ["machines:read", "machines:write", "dns:write"],
    {
      ...f.policy,
      machines: { existing_ids: [b.machine], allow_create: false },
      dns_connections: { existing_ids: [connection.id], allow_create: false },
    },
  );
  const kp = { ...p, kind: "key" as const, hash: await digest(key.token) };
  const next = await repo.prepare(kp, b.machine, b.node.node_id, b.preview.id);
  const bob = {
    ...p,
    id: f.ids.bob,
    hash: await digest(f.cookies.bob.split("=")[1]),
  };
  await assert.rejects(() => repo.operation(bob, next.id), {
    code: "not_found",
  });
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.dns_connections.existing_ids',json('[]')) WHERE token_hash=?",
    )
    .bind(kp.hash)
    .run();
  await assert.rejects(
    () =>
      repo.claimSubmission(kp, next.id, 1, {
        authorityFingerprint: next.authority_fingerprint,
        recordsFingerprint: next.records_fingerprint,
      }),
    {
      code: "not_found",
    },
  );
  assert.equal((await repo.operation(p, next.id)).state, "prepared");
  await new DNSConnectionsService(f.env, p).rotate(
    connection.id,
    1,
    { token: "rotated-operation-token-123456789" },
    "operation-rotate-token",
  );
  await assert.rejects(
    () =>
      repo.claimSubmission(p, next.id, 1, {
        authorityFingerprint: next.authority_fingerprint,
        recordsFingerprint: next.records_fingerprint,
      }),
    {
      code: "revision_conflict",
    },
  );
  await repo.cancelPrepared(p, next.id, 1);
  await assert.rejects(
    () => repo.prepare(p, b.machine, b.node.node_id, b.preview.id),
    { code: "revision_conflict" },
  );
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) AS n FROM node_domain_bindings")
      .first("n"),
    0,
  );
});

test("replaced and expired previews cannot cross the durable submission boundary", async (t) => {
  const { f, p, nodes, connection, repo } = await fixture(t),
    a = nodes[0];
  const op = await repo.prepare(p, a.machine, a.node.node_id, a.preview.id);
  const latest = await new NodeDNSPreviewsService(f.env, p, () => ({
    authoritySnapshot: async () => ({
      state: "eligible",
      fingerprint: "a".repeat(64),
      conflicts: [],
    }),
    records: async () => [],
  })).preview(a.machine, a.node.node_id, {
    node_revision: a.node.revision,
    connection_id: connection.id,
    connection_revision: 1,
    ipv4: ["192.0.2.2"],
    ipv6: [],
    ttl: 300,
  });
  await assert.rejects(
    () =>
      repo.claimSubmission(p, op.id, 1, {
        authorityFingerprint: op.authority_fingerprint,
        recordsFingerprint: op.records_fingerprint,
      }),
    { code: "revision_conflict" },
  );
  await repo.cancelPrepared(p, op.id, 1);
  await f.db
    .prepare("UPDATE node_dns_previews SET expires_at=0 WHERE node_id=?")
    .bind(a.node.node_id)
    .run();
  await assert.rejects(
    () => repo.prepare(p, a.machine, a.node.node_id, latest.id),
    { code: "revision_conflict" },
  );
  assert.equal(
    await f.db
      .prepare(
        "SELECT COUNT(*) AS n FROM dns_operations WHERE state='submitting'",
      )
      .first("n"),
    0,
  );
});

test("executor persists before its only write and binds only after read-back, including a lost response", async (t) => {
  const { DNSOperationsService } =
    await import("../src/services/dns-operations.ts");
  const { CloudflareDNS } = await import("../src/adapters/cloudflare-dns.ts");
  const { f, p, nodes, repo } = await fixture(t),
    a = nodes[0];
  // Use an actual adapter for both the fresh preview and execution so its
  // authority fingerprint, record normalization and operation markers agree.
  let writes = 0;
  let stored: any[] = [];
  const factory = (grant: any) =>
    new CloudflareDNS(grant, (async (input: any, init: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/batch")) {
        writes++;
        const persisted = await f.db
          .prepare("SELECT state FROM dns_operations WHERE node_id=?")
          .bind(a.node.node_id)
          .first("state");
        assert.equal(persisted, "submitting");
        stored = JSON.parse(String(init.body)).posts.map((row: any) => ({
          ...row,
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
          ? stored
          : {
              id: grant.zone_id,
              name: grant.zone_name,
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
    }) as typeof fetch);
  const preview = await new NodeDNSPreviewsService(f.env, p, factory).preview(
    a.machine,
    a.node.node_id,
    {
      node_revision: a.node.revision,
      connection_id: a.preview.connection_id,
      connection_revision: 1,
      ipv4: ["192.0.2.1"],
      ipv6: [],
      ttl: 300,
    },
  );
  const op = await repo.prepare(p, a.machine, a.node.node_id, preview.id);
  const service = new DNSOperationsService(f.env, p, factory);
  const result = await service.execute(op.id);
  assert.equal(result.state, "confirmed");
  assert.equal(writes, 1);
  assert.equal((await service.execute(op.id)).state, "confirmed");
  assert.equal(writes, 1);
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) AS n FROM node_domain_bindings")
      .first("n"),
    1,
  );
});
test("executor resumes an interrupted submission by reads only and never treats missing records as permission to write", async (t) => {
  const { DNSOperationsService } =
    await import("../src/services/dns-operations.ts");
  const { f, p, nodes, repo } = await fixture(t),
    a = nodes[0],
    op = await repo.prepare(p, a.machine, a.node.node_id, a.preview.id);
  await repo.claimSubmission(p, op.id, 1, {
    authorityFingerprint: op.authority_fingerprint,
    recordsFingerprint: op.records_fingerprint,
  });
  let writes = 0;
  const service = new DNSOperationsService(f.env, p, () => ({
    authoritySnapshot: async () => ({
      state: "eligible",
      fingerprint: op.authority_fingerprint,
      conflicts: [],
    }),
    records: async () => [],
    submit: async () => {
      writes++;
      throw Error("must not write");
    },
    recoverCreation: async () => ({ state: "unconfirmed", records: [] }),
  }));
  assert.equal((await service.execute(op.id)).state, "unconfirmed");
  assert.equal((await service.execute(op.id)).state, "unconfirmed");
  assert.equal(writes, 0);
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) AS n FROM node_domain_bindings")
      .first("n"),
    0,
  );
});

test("recovery pins replacement authority and rejects revocation during provider reads", async (t) => {
  const { DNSOperationsService } =
    await import("../src/services/dns-operations.ts");
  const { f, p, nodes, repo } = await fixture(t),
    a = nodes[0];
  const op = await repo.prepare(p, a.machine, a.node.node_id, a.preview.id);
  const connections = new DNSConnectionsService(f.env, p);
  const replacement = await connections.create(
    {
      name: "Replacement",
      provider: "cloudflare",
      zone_id: "a".repeat(32),
      zone_name: "example.invalid",
      names: ["example.invalid"],
      token: "replacement-service-token-123456789",
    },
    "replacement-service-create",
  );
  let reads = 0,
    rotate = true;
  const service = new DNSOperationsService(f.env, p, () => ({
    authoritySnapshot: async () => {
      reads++;
      return {
        state: "eligible",
        fingerprint: op.authority_fingerprint,
        conflicts: [],
      };
    },
    records: async () => {
      throw Error("must not plan new writes");
    },
    submit: async () => {
      throw Error("must not write");
    },
    recoverCreation: async () => {
      if (rotate) {
        rotate = false;
        await connections.rotate(
          replacement.id,
          1,
          { token: "replacement-service-rotated-123456789" },
          "rotate-during-recovery",
        );
      }
      return {
        state: "confirmed",
        records: a.preview.changes.map((c) => ({
          ...c.after,
          id: "record-original",
          version: "provider-version",
        })),
      };
    },
  }));
  await assert.rejects(
    () =>
      service.recover(a.machine, a.node.node_id, op.id, 1, {
        connection_id: replacement.id,
        connection_revision: 1,
      }),
    { code: "revision_conflict" },
  );
  assert.equal(reads, 0);
  await repo.claimSubmission(p, op.id, 1, {
    authorityFingerprint: op.authority_fingerprint,
    recordsFingerprint: op.records_fingerprint,
  });
  await assert.rejects(
    () =>
      service.recover(a.machine, a.node.node_id, op.id, 2, {
        connection_id: replacement.id,
        connection_revision: 1,
      }),
    { code: "revision_conflict" },
  );
  assert.equal((await repo.operation(p, op.id)).state, "submitting");
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) AS n FROM node_domain_bindings")
      .first("n"),
    0,
  );
  const nodesService = new NodeConfigService(f.env, p);
  const before = await nodesService.get(a.machine, a.node.node_id);
  await nodesService.update(
    a.machine,
    a.node.node_id,
    before.machine_revision,
    {
      node_revision: before.node.revision,
      name: before.node.name,
      settings: { ...before.node.settings, server: "new.example.invalid" },
      member_ids: [p.id],
    },
  );
  const newer = await nodesService.get(a.machine, a.node.node_id);
  assert.deepEqual(newer.node.member_ids, [p.id]);
  const done = await service.recover(a.machine, a.node.node_id, op.id, 2, {
    connection_id: replacement.id,
    connection_revision: 2,
  });
  assert.equal(done.state, "confirmed");
  const stored = await repo.operation(p, op.id);
  assert.equal(stored.intent, op.intent);
  assert.equal(stored.preview, op.preview);
  assert.equal(stored.node_revision, op.node_revision);
  assert.deepEqual(await nodesService.get(a.machine, a.node.node_id), newer);
  assert.equal(
    await f.db
      .prepare("SELECT connection_id FROM node_domain_bindings WHERE node_id=?")
      .bind(a.node.node_id)
      .first("connection_id"),
    replacement.id,
  );
});

test("node archival checks current DNS impact and cannot strand a pending operation", async (t) => {
  const { f, p, nodes, repo } = await fixture(t),
    a = nodes[0],
    base = `/machines/${a.machine}/nodes/${a.node.node_id}`;
  let response = await f.request(base + "/archive-impact", "alice");
  assert.equal(response.status, 200);
  const initial = await response.json();
  assert.equal(initial.can_archive, true);
  assert.equal(initial.retained_dns_records, 0);
  assert.equal(initial.dns_operation_pending, false);
  assert.equal((await f.request(base + "/archive-impact", "bob")).status, 404);
  const key = await f.createKey("alice", ["machines:read"], {
    ...f.policy,
    machines: { existing_ids: [], allow_create: false },
  });
  assert.equal(
    (await f.request(base + "/archive-impact", key.token)).status,
    404,
  );
  const op = await repo.prepare(p, a.machine, a.node.node_id, a.preview.id);
  const { NodeConfigRepository } =
    await import("../src/repositories/node-configs.ts");
  const stale = new NodeConfigRepository(f.env.DB);
  stale.archiveImpact = async () => initial;
  await assert.rejects(
    () =>
      stale.archive(
        p,
        a.machine,
        a.node.node_id,
        initial.machine_revision,
        initial.node_revision,
        true,
      ),
    { code: "revision_conflict" },
  );
  response = await f.request(
    base + "/archive",
    "alice",
    "POST",
    { node_revision: initial.node_revision, retain_dns_records: true },
    { "If-Match": `"${initial.machine_revision}"` },
  );
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, "node_dns_pending");
  const blocked = await (
    await f.request(base + "/archive-impact", "alice")
  ).json();
  assert.equal(blocked.can_archive, false);
  assert.equal(blocked.dns_operation_pending, true);
  assert.equal(
    await f.db
      .prepare("SELECT archived_at FROM node_instances WHERE id=?")
      .bind(a.node.node_id)
      .first("archived_at"),
    null,
  );
  await repo.cancelPrepared(p, op.id, op.revision);
  response = await f.request(
    base + "/archive",
    "alice",
    "POST",
    { node_revision: initial.node_revision },
    { "If-Match": `"${initial.machine_revision}"` },
  );
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(
    (await (await f.request(base + "/archive-impact", "alice")).json())
      .can_archive,
    false,
  );
});

test("archiving detaches an active binding and preserves readable immutable DNS history", async (t) => {
  const { f, p, nodes, repo } = await fixture(t),
    a = nodes[0],
    base = `/machines/${a.machine}/nodes/${a.node.node_id}`;
  const op = await repo.prepare(p, a.machine, a.node.node_id, a.preview.id);
  await repo.claimSubmission(p, op.id, 1, {
    authorityFingerprint: op.authority_fingerprint,
    recordsFingerprint: op.records_fingerprint,
  });
  await repo.completeConfirmed(
    p,
    op.id,
    2,
    a.preview.changes.map((c) => ({
      ...c.after,
      id: "record-keep",
      version: "provider-original",
    })),
  );
  const live = await (await f.request(base + "/dns-binding", "alice")).json();
  assert.equal(live.active.operation_id, op.id);
  assert.equal(live.latest_detached, null);
  const before = await f.db
    .prepare("SELECT * FROM node_domain_bindings WHERE node_id=?")
    .bind(a.node.node_id)
    .first();
  {
    const { readFile } = await import("node:fs/promises"),
      { migrationStatements } =
        await import("./fixtures/migration-statements.ts");
    await f.db.prepare("DROP TABLE node_domain_binding_history").run();
    const sql = await readFile(
      new URL(
        "../../../packages/database/migrations/0071_dns_binding_history.sql",
        import.meta.url,
      ),
      "utf8",
    );
    for (const statement of migrationStatements(sql))
      await f.db.prepare(statement).run();
    assert.deepEqual(
      await f.db
        .prepare("SELECT * FROM node_domain_bindings WHERE node_id=?")
        .bind(a.node.node_id)
        .first(),
      before,
    );
    assert.equal(
      await f.db
        .prepare("SELECT COUNT(*) AS n FROM node_domain_binding_history")
        .first("n"),
      0,
    );
  }
  const impact = await (
    await f.request(base + "/archive-impact", "alice")
  ).json();
  assert.equal(impact.retained_dns_records, 1);
  assert.equal(impact.can_archive, true);
  assert.equal(impact.dns_operation_pending, false);
  assert.deepEqual(
    Object.keys(impact).sort(),
    [
      "node_id",
      "node_revision",
      "machine_revision",
      "can_archive",
      "dns_operation_pending",
      "retained_dns_records",
    ].sort(),
  );
  const headers = { "If-Match": `"${impact.machine_revision}"` };
  let response = await f.request(
    base + "/archive",
    "alice",
    "POST",
    { node_revision: impact.node_revision },
    headers,
  );
  assert.equal(response.status, 409);
  assert.equal(
    (await response.json()).error.code,
    "dns_retention_confirmation_required",
  );
  response = await f.request(
    base + "/archive",
    "alice",
    "POST",
    { node_revision: impact.node_revision, retain_dns_records: true },
    headers,
  );
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) AS n FROM node_domain_bindings WHERE node_id=?")
      .bind(a.node.node_id)
      .first("n"),
    0,
  );
  const historical = await f.db
    .prepare("SELECT * FROM node_domain_binding_history WHERE node_id=?")
    .bind(a.node.node_id)
    .first();
  assert(historical);
  const { detached_at, reason, ...retained } = historical;
  assert.deepEqual(retained, before);
  assert.equal(reason, "node_archived");
  assert.equal(typeof detached_at, "number");
  const binding = await (
    await f.request(base + "/dns-binding", "alice")
  ).json();
  assert.equal(binding.active, null);
  assert.equal(binding.latest_detached.operation_id, op.id);
  assert.equal(binding.latest_detached.records.length, 1);
  assert.equal(binding.latest_detached.records[0].address, "192.0.2.1");
  assert.equal((await f.request(base + "/dns-binding", "bob")).status, 404);
  const noGrant = await f.createKey("alice", ["machines:read", "dns:read"], {
    ...f.policy,
    machines: { existing_ids: [a.machine], allow_create: false },
    dns_connections: { existing_ids: [], allow_create: false },
  });
  assert.equal(
    (await f.request(base + "/dns-binding", noGrant.token)).status,
    404,
  );
  const readKey = await f.createKey("alice", ["machines:read", "dns:read"], {
    ...f.policy,
    machines: { existing_ids: [a.machine], allow_create: false },
    dns_connections: { existing_ids: [op.connection_id], allow_create: false },
  });
  assert.equal(
    (await f.request(base + "/dns-binding", readKey.token)).status,
    200,
  );
  assert.equal(
    (
      await f.request(
        "/dns-connections/" + op.connection_id + "/revoke",
        "alice",
        "POST",
        {},
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const revoked = await (
    await f.request(base + "/dns-binding", readKey.token)
  ).json();
  assert.equal(revoked.latest_detached.connection.status, "revoked");
  for (const record of binding.latest_detached.records) {
    assert.equal(Object.hasOwn(record, "id"), false);
    assert.equal(Object.hasOwn(record, "version"), false);
  }
  await assert.rejects(() =>
    f.db
      .prepare(
        "UPDATE node_domain_binding_history SET name='changed.invalid' WHERE node_id=?",
      )
      .bind(a.node.node_id)
      .run(),
  );
  // Simulate the pre-0071 populated shape: old releases kept bindings on archived nodes.
  await f.db
    .prepare(
      "INSERT INTO node_domain_bindings SELECT node_id,operation_id,owner_id,connection_id,zone_id,name,records,revision,created_at FROM node_domain_binding_history WHERE node_id=?",
    )
    .bind(a.node.node_id)
    .run();
  await f.db.prepare("DROP TABLE node_domain_binding_history").run();
  const { readFile } = await import("node:fs/promises"),
    { migrationStatements } =
      await import("./fixtures/migration-statements.ts");
  const migration = await readFile(
    new URL(
      "../../../packages/database/migrations/0071_dns_binding_history.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(migration))
    await f.db.prepare(statement).run();
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) AS n FROM node_domain_bindings")
      .first("n"),
    0,
  );
  const migrated = await f.db
    .prepare("SELECT * FROM node_domain_binding_history WHERE node_id=?")
    .bind(a.node.node_id)
    .first();
  assert(migrated);
  const {
    detached_at: migratedTime,
    reason: migratedReason,
    ...migratedData
  } = migrated;
  assert.deepEqual(migratedData, before);
  assert.equal(migratedReason, "node_archived");
  const oldReceipts = await readFile(
    new URL(
      "../../../packages/database/migrations/0070_dns_operation_receipts.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(oldReceipts))
    await f.db.prepare(statement).run();
  const receiptsBefore = await f.db
    .prepare("SELECT * FROM operation_receipts ORDER BY id")
    .all();
  const upgrade = await readFile(
    new URL(
      "../../../packages/database/migrations/0072_dns_binding_detach.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(upgrade))
    await f.db.prepare(statement).run();
  assert.deepEqual(
    (await f.db.prepare("SELECT * FROM operation_receipts ORDER BY id").all())
      .results,
    receiptsBefore.results,
  );
  assert.deepEqual(
    await f.db
      .prepare("SELECT * FROM node_domain_binding_history WHERE node_id=?")
      .bind(a.node.node_id)
      .first(),
    migrated,
  );

  assert.equal(typeof migratedTime, "number");

  assert.equal((await repo.operation(p, op.id)).state, "confirmed");
  const spec = await (await f.request("/openapi.json", "alice")).json();
  assert.equal(
    spec.paths["/api/v1/machines/{id}/nodes/{nodeId}/archive-impact"].get
      .operationId,
    "getNodeArchiveImpact",
  );
  assert(spec.components.schemas.NodeArchiveImpact);
});

test("manual detach is atomic, scoped, retryable and cannot detach a newer binding", async (t) => {
  const { f, p, nodes, connection, repo } = await fixture(t),
    a = nodes[0],
    base = `/machines/${a.machine}/nodes/${a.node.node_id}`;
  const bind = async (previewId: string) => {
    const op = await repo.prepare(p, a.machine, a.node.node_id, previewId);
    await repo.claimSubmission(p, op.id, 1, {
      authorityFingerprint: op.authority_fingerprint,
      recordsFingerprint: op.records_fingerprint,
    });
    await repo.completeConfirmed(
      p,
      op.id,
      2,
      a.preview.changes.map((c) => ({
        ...c.after,
        id: "manual-record",
        version: "v1",
      })),
    );
    return op;
  };
  const op = await bind(a.preview.id),
    input = { operation_id: op.id, retain_dns_records: true },
    path = base + "/dns-binding/detach";
  const machineBefore = await f.db
    .prepare("SELECT revision,desired_revision FROM machines WHERE id=?")
    .bind(a.machine)
    .first();
  const headers = {
    "If-Match": '"1"',
    "Idempotency-Key": "manual-detach-request-01",
  };
  assert.equal(
    (await f.request(path, "bob", "POST", input, headers)).status,
    409,
  );
  assert.equal(
    (await f.request(path, "alice", "POST", { operation_id: op.id }, headers))
      .status,
    400,
  );
  assert.equal((await f.request(path, "alice", "POST", input)).status, 400);
  const limited = await f.createKey(
    "alice",
    ["machines:read", "machines:write", "dns:write"],
    {
      ...f.policy,
      machines: { existing_ids: [a.machine], allow_create: false },
      dns_connections: { existing_ids: [], allow_create: false },
    },
  );
  assert.equal(
    (await f.request(path, limited.token, "POST", input, headers)).status,
    409,
  );
  const key = await f.createKey(
    "alice",
    ["machines:read", "machines:write", "dns:read", "dns:write"],
    {
      ...f.policy,
      machines: { existing_ids: [a.machine], allow_create: false },
      dns_connections: { existing_ids: [connection.id], allow_create: false },
    },
  );
  // Local detachment does not require a still-valid provider credential.
  await new DNSConnectionsService(f.env, p).rotate(
    connection.id,
    1,
    { token: "manual-detach-rotated-123456789" },
    "manual-detach-rotate-01",
  );
  const replies = await Promise.all([
    f.request(path, key.token, "POST", input, headers),
    f.request(path, key.token, "POST", input, headers),
  ]);
  assert.deepEqual(
    replies.map((r) => r.status),
    [200, 200],
  );
  const state = await (await f.request(base + "/dns-binding", "alice")).json();
  assert.equal(state.active, null);
  assert.equal(state.latest_detached.reason, "manual");
  assert.equal(state.latest_detached.operation_id, op.id);
  assert.equal(
    await f.db
      .prepare(
        "SELECT COUNT(*) AS n FROM operation_receipts WHERE resource_kind='dns_binding'",
      )
      .first("n"),
    1,
  );
  assert.deepEqual(
    await f.db
      .prepare("SELECT revision,desired_revision FROM machines WHERE id=?")
      .bind(a.machine)
      .first(),
    machineBefore,
  );
  assert.equal(
    await f.db
      .prepare("SELECT archived_at FROM node_instances WHERE id=?")
      .bind(a.node.node_id)
      .first("archived_at"),
    null,
  );
  const preview = await new NodeDNSPreviewsService(f.env, p, () => ({
    authoritySnapshot: async () => ({
      state: "eligible",
      fingerprint: "a".repeat(64),
      conflicts: [],
    }),
    records: async () => [],
  })).preview(a.machine, a.node.node_id, {
    node_revision: a.node.revision,
    connection_id: connection.id,
    connection_revision: 2,
    ipv4: ["192.0.2.1"],
    ipv6: [],
    ttl: 300,
  });
  const next = await bind(preview.id);
  assert.equal(
    (await f.request(path, key.token, "POST", input, headers)).status,
    200,
  );
  assert.equal(
    (await (await f.request(base + "/dns-binding", "alice")).json()).active
      .operation_id,
    next.id,
  );
  assert.equal(
    (await f.request(path, "alice", "POST", input, { "If-Match": '"1"' }))
      .status,
    409,
  );
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.dns_connections.existing_ids',json('[]')) WHERE id=?",
    )
    .bind(key.key.id)
    .run();
  assert.equal(
    (await f.request(path, key.token, "POST", input, headers)).status,
    409,
  );
  const spec = await (await f.request("/openapi.json", "alice")).json();
  const route =
    spec.paths["/api/v1/machines/{id}/nodes/{nodeId}/dns-binding/detach"].post;
  assert.equal(route.operationId, "detachNodeDNSBinding");
  for (const name of ["If-Match", "Idempotency-Key"])
    assert(route.parameters.some((p: any) => p.name === name && p.required));
});

test("binding mutation previews persist exact owned intent and reject changed authority after provider IO", async (t) => {
  const { DNSMutationPreviewsService } =
    await import("../src/services/dns-mutation-previews.ts");
  const { f, p, nodes, repo, connection } = await fixture(t),
    a = nodes[0];
  let op = await repo.prepare(p, a.machine, a.node.node_id, a.preview.id);
  op = await repo.claimSubmission(p, op.id, 1, {
    authorityFingerprint: op.authority_fingerprint,
    recordsFingerprint: op.records_fingerprint,
  });
  const records = a.preview.changes.map((c, i) => ({
    ...c.after,
    id: String(i + 1).repeat(32),
    version: "v1",
  }));
  await repo.completeConfirmed(p, op.id, op.revision, records);
  const input = {
    action: "update",
    node_revision: a.node.revision,
    connection_id: connection.id,
    connection_revision: 1,
    binding_operation_id: op.id,
    binding_revision: 1,
    ipv4: ["192.0.2.9"],
    ipv6: [],
    ttl: 300,
  };
  let reads = 0,
    changed = false,
    revoke = false;
  const service = new DNSMutationPreviewsService(f.env, p, () => ({
    authoritySnapshot: async () => ({
      state: "eligible",
      fingerprint: "a".repeat(64),
      conflicts: [],
    }),
    records: async () => {
      reads++;
      if (revoke)
        await new DNSConnectionsService(f.env, p).revoke(
          connection.id,
          1,
          "mutation-revoke-fixture",
        );
      return changed
        ? records.map((r) => ({ ...r, version: "external" }))
        : records;
    },
  }));
  const preview = await service.preview(a.machine, a.node.node_id, input);
  assert.equal(preview.state, "changes");
  assert.equal(preview.changes[0].action, "update");
  const saved = await f.env
    .DB!.prepare("SELECT * FROM node_dns_mutation_previews WHERE node_id=?")
    .bind(a.node.node_id)
    .first<any>();
  assert.equal(saved.binding_operation_id, op.id);
  assert.equal(JSON.parse(saved.intent).mutation.managed[0].id, records[0].id);
  assert(!JSON.stringify(saved).includes("operation-fixture-token"));
  await assert.rejects(
    () =>
      service.preview(a.machine, a.node.node_id, {
        ...input,
        binding_revision: 2,
      }),
    { code: "revision_conflict" },
  );
  assert.equal(reads, 1);
  const bob = {
    ...p,
    id: f.ids.bob,
    hash: await digest(f.cookies.bob.split("=")[1]),
  };
  await assert.rejects(
    () =>
      new DNSMutationPreviewsService(f.env, bob, service.provider).preview(
        a.machine,
        a.node.node_id,
        input,
      ),
    { code: "revision_conflict" },
  );
  const key = await f.createKey(
    "alice",
    ["machines:read", "machines:write", "dns:write"],
    {
      ...f.policy,
      machines: { existing_ids: [a.machine], allow_create: false },
      dns_connections: { existing_ids: [], allow_create: false },
    },
  );
  const kp = { ...p, kind: "key" as const, hash: await digest(key.token) };
  await assert.rejects(
    () =>
      new DNSMutationPreviewsService(f.env, kp, service.provider).preview(
        a.machine,
        a.node.node_id,
        input,
      ),
    { code: "revision_conflict" },
  );
  assert.equal(reads, 1);
  await assert.rejects(
    () =>
      service.repo.saveMutation(p, a.machine, a.node.node_id, input as any, {
        id: crypto.randomUUID(),
        started_at: saved.started_at,
        expires_at: saved.expires_at,
        preview: {},
        intent: {},
        authority: null,
        records: null,
      }),
    { code: "revision_conflict" },
  );
  const deleting = {
    action: "delete",
    node_revision: input.node_revision,
    connection_id: input.connection_id,
    connection_revision: 1,
    binding_operation_id: op.id,
    binding_revision: 1,
  };
  const deletion = await service.preview(a.machine, a.node.node_id, deleting);
  assert.equal(deletion.changes[0].action, "delete");
  changed = true;
  assert.equal(
    (await service.preview(a.machine, a.node.node_id, deleting)).state,
    "blocked",
  );
  const before = await f.env
    .DB!.prepare("SELECT id FROM node_dns_mutation_previews WHERE node_id=?")
    .bind(a.node.node_id)
    .first<any>();
  changed = false;
  revoke = true;
  await assert.rejects(
    () => service.preview(a.machine, a.node.node_id, input),
    { code: "revision_conflict" },
  );
  const retained = await f.env
    .DB!.prepare("SELECT id FROM node_dns_mutation_previews WHERE node_id=?")
    .bind(a.node.node_id)
    .first<any>();
  assert.equal(retained.id, before.id);
  assert.deepEqual(
    JSON.parse(
      (
        await f.env
          .DB!.prepare(
            "SELECT records FROM node_domain_bindings WHERE node_id=?",
          )
          .bind(a.node.node_id)
          .first<any>()
      ).records,
    ),
    records,
  );
});

test("mutation operations share durable locks, immutable intent and exactly-once submission with creation", async (t) => {
  const { DNSMutationPreviewsService } =
    await import("../src/services/dns-mutation-previews.ts");
  const { DNSMutationOperationsRepository } =
    await import("../src/repositories/dns-mutation-operations.ts");
  const { DNSOperationsService } =
    await import("../src/services/dns-operations.ts");
  const { DNSBindingsRepository } =
    await import("../src/repositories/dns-bindings.ts");
  const { f, p, nodes, repo, connection } = await fixture(t),
    a = nodes[0];
  const initial = await repo.prepare(
    p,
    a.machine,
    a.node.node_id,
    a.preview.id,
  );
  await repo.claimSubmission(p, initial.id, 1, {
    authorityFingerprint: initial.authority_fingerprint,
    recordsFingerprint: initial.records_fingerprint,
  });
  const records = a.preview.changes.map((c, i) => ({
    ...c.after,
    id: String(i + 1).repeat(32),
    version: "v1",
  }));
  await repo.completeConfirmed(p, initial.id, 2, records);
  const beforeMigration = await repo.operation(p, initial.id);
  await f.db.prepare("DROP TRIGGER dns_operations_mutation_insert").run();
  await f.db.prepare("DROP TRIGGER dns_operations_mutation_immutable").run();
  await f.db.prepare("ALTER TABLE dns_operations DROP COLUMN mutation").run();
  await f.db.prepare("ALTER TABLE dns_operations DROP COLUMN kind").run();
  const { readFile } = await import("node:fs/promises");
  const { migrationStatements } =
    await import("./fixtures/migration-statements.ts");
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0074_dns_mutation_operations.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(sql))
    await f.db.prepare(statement).run();
  assert.deepEqual(await repo.operation(p, initial.id), beforeMigration);
  const input = {
    action: "delete",
    node_revision: a.node.revision,
    connection_id: connection.id,
    connection_revision: 1,
    binding_operation_id: initial.id,
    binding_revision: 1,
  };
  const previews = new DNSMutationPreviewsService(f.env, p, () => ({
    authoritySnapshot: async () => ({
      state: "eligible",
      fingerprint: "a".repeat(64),
      conflicts: [],
    }),
    records: async () => records,
  }));
  const preview = await previews.preview(a.machine, a.node.node_id, input);
  const mutations = new DNSMutationOperationsRepository(f.env.DB);
  const op = await mutations.prepareMutation(
    p,
    a.machine,
    a.node.node_id,
    preview.id,
  );
  assert.equal(op.kind, "delete");
  assert.deepEqual(
    JSON.parse(op.mutation!).managed,
    JSON.parse(
      (
        await f.db
          .prepare("SELECT records FROM node_domain_bindings WHERE node_id=?")
          .bind(a.node.node_id)
          .first<any>()
      ).records,
    ),
  );
  await assert.rejects(
    () => mutations.prepareMutation(p, a.machine, a.node.node_id, preview.id),
    { code: "revision_conflict" },
  );
  await assert.rejects(() =>
    f.db
      .prepare(
        "UPDATE dns_operations SET mutation='{}',revision=revision+1,state='submitting' WHERE id=?",
      )
      .bind(op.id)
      .run(),
  );
  await assert.rejects(() =>
    f.db
      .prepare(
        "UPDATE dns_operations SET kind='create',revision=revision+1,state='submitting' WHERE id=?",
      )
      .bind(op.id)
      .run(),
  );
  assert.equal(
    (await new DNSOperationsService(f.env, p).latest(a.machine, a.node.node_id))
      .operation!.kind,
    "delete",
  );
  const evidence = {
    authorityFingerprint: op.authority_fingerprint,
    recordsFingerprint: op.records_fingerprint,
  };
  await assert.rejects(
    () =>
      mutations.claimSubmission(p, op.id, 1, {
        ...evidence,
        recordsFingerprint: "stale",
      }),
    { code: "revision_conflict" },
  );
  await f.db
    .prepare("UPDATE node_domain_bindings SET revision=2 WHERE node_id=?")
    .bind(a.node.node_id)
    .run();
  await assert.rejects(() => mutations.claimSubmission(p, op.id, 1, evidence), {
    code: "revision_conflict",
  });
  assert.equal((await mutations.operation(p, op.id)).state, "prepared");
  await f.db
    .prepare("UPDATE node_domain_bindings SET revision=1 WHERE node_id=?")
    .bind(a.node.node_id)
    .run();
  const claims = await Promise.allSettled([
    mutations.claimSubmission(p, op.id, 1, evidence),
    mutations.claimSubmission(p, op.id, 1, evidence),
  ]);
  assert.equal(claims.filter((x) => x.status === "fulfilled").length, 1);
  await assert.rejects(() => mutations.cancelPrepared(p, op.id, 2), {
    code: "revision_conflict",
  });
  await assert.rejects(
    () =>
      new DNSBindingsRepository(f.env.DB).detach(
        p,
        a.machine,
        a.node.node_id,
        initial.id,
        1,
      ),
    { code: "revision_conflict" },
  );
  await assert.rejects(
    () => previews.preview(a.machine, a.node.node_id, input),
    { code: "revision_conflict" },
  );
  const restarted = new DNSMutationOperationsRepository(f.env.DB);
  await restarted.observe(p, op.id, 2, "unconfirmed");
  assert.equal((await restarted.operation(p, op.id)).state, "unconfirmed");
  await assert.rejects(() => restarted.claimSubmission(p, op.id, 3, evidence), {
    code: "revision_conflict",
  });
  await assert.rejects(
    () => restarted.completeConfirmed(p, op.id, 3, records),
    { code: "revision_conflict" },
  );
  const impact = await new NodeConfigService(f.env, p).archiveImpact(
    a.machine,
    a.node.node_id,
  );
  assert.equal(impact.dns_operation_pending, true);
  const oldBinding = await f.db
    .prepare(
      "SELECT operation_id,revision FROM node_domain_bindings WHERE node_id=?",
    )
    .bind(a.node.node_id)
    .first<any>();
  assert.deepEqual(oldBinding, { operation_id: initial.id, revision: 1 });
});

test("mutation executor recovers lost replies once and atomically archives update/delete binding snapshots", async (t) => {
  const { DNSMutationPreviewsService } =
    await import("../src/services/dns-mutation-previews.ts");
  const { DNSMutationOperationsService } =
    await import("../src/services/dns-mutation-operations.ts");
  const { DNSBindingsService } =
    await import("../src/services/dns-bindings.ts");
  const { reconcileDNSMutation } =
    await import("../src/domain/dns-mutation-recovery.ts");
  const { f, p, nodes, repo, connection } = await fixture(t),
    a = nodes[0];
  const initial = await repo.prepare(
    p,
    a.machine,
    a.node.node_id,
    a.preview.id,
  );
  await repo.claimSubmission(p, initial.id, 1, {
    authorityFingerprint: initial.authority_fingerprint,
    recordsFingerprint: initial.records_fingerprint,
  });
  await repo.completeConfirmed(
    p,
    initial.id,
    2,
    a.preview.changes.map((c) => ({
      ...c.after,
      id: "1".repeat(32),
      version: "v1",
    })),
  );
  const original = await f.db
    .prepare("SELECT * FROM node_domain_bindings WHERE node_id=?")
    .bind(a.node.node_id)
    .first<any>();
  let stored = JSON.parse(original.records),
    writes = 0,
    loseRead = true;
  const provider = {
    authoritySnapshot: async () => ({
      state: "eligible" as const,
      fingerprint: "a".repeat(64),
      conflicts: [],
    }),
    records: async () => stored,
    submit: async (_name: string, changes: unknown) => {
      writes++;
      for (const c of changes as any[]) {
        if (c.action === "update")
          stored = stored.map((r: any) =>
            r.id === c.before.id ? { ...r, ...c.after, version: "v2" } : r,
          );
        if (c.action === "delete")
          stored = stored.filter((r: any) => r.id !== c.before.id);
      }
      throw Error("lost response after commit");
    },
    recoverMutation: async (_name: string, _id: string, intent: unknown) => {
      if (loseRead) throw Error("read temporarily unavailable");
      return reconcileDNSMutation(intent, stored, new Set());
    },
  };
  const previews = new DNSMutationPreviewsService(f.env, p, () => provider);
  const executor = new DNSMutationOperationsService(f.env, p, () => provider);
  const input = {
    action: "update",
    node_revision: a.node.revision,
    connection_id: connection.id,
    connection_revision: 1,
    binding_operation_id: initial.id,
    binding_revision: 1,
    ipv4: ["192.0.2.9"],
    ipv6: [],
    ttl: 600,
  };
  const preview = await previews.preview(a.machine, a.node.node_id, input);
  const op = await executor.repo.prepareMutation(
    p,
    a.machine,
    a.node.node_id,
    preview.id,
  );
  const unknown = await executor.execute(op.id, 1);
  assert.equal(unknown.state, "unconfirmed");
  assert.equal(writes, 1);
  assert.deepEqual(
    await f.db
      .prepare("SELECT * FROM node_domain_bindings WHERE node_id=?")
      .bind(a.node.node_id)
      .first(),
    original,
  );
  await assert.rejects(
    () => executor.repo.completeMutation(p, op.id, unknown.revision, []),
    { code: "revision_conflict" },
  );
  assert.equal(
    (
      await f.db
        .prepare(
          "SELECT COUNT(*) AS n FROM node_domain_binding_history WHERE node_id=?",
        )
        .bind(a.node.node_id)
        .first<any>()
    ).n,
    0,
  );
  const base = `/machines/${a.machine}/nodes/${a.node.node_id}/dns-operation`;
  const status = await (await f.request(base, "alice")).json();
  assert.equal(status.operation.kind, "update");
  assert.equal(status.operation.state, "unconfirmed");
  for (const key of [
    "intent",
    "mutation",
    "authority_fingerprint",
    "records_fingerprint",
  ])
    assert(!(key in status.operation));
  assert.equal((await f.request(base, "bob")).status, 404);
  const replacement = await new DNSConnectionsService(f.env, p).create(
    {
      name: "Replacement access",
      provider: "cloudflare",
      zone_id: "a".repeat(32),
      zone_name: "example.invalid",
      names: ["example.invalid"],
      token: "replacement-fixture-token-123456",
    },
    "mutation-replacement-access",
  );
  await new DNSConnectionsService(f.env, p).revoke(
    connection.id,
    1,
    "mutation-original-revoke",
  );
  const nodesService = new NodeConfigService(f.env, p);
  const beforeRecovery = await nodesService.get(a.machine, a.node.node_id);
  await nodesService.update(
    a.machine,
    a.node.node_id,
    beforeRecovery.machine_revision,
    {
      node_revision: beforeRecovery.node.revision,
      name: beforeRecovery.node.name,
      settings: {
        ...beforeRecovery.node.settings,
        server: "new.example.invalid",
      },
      member_ids: beforeRecovery.node.member_ids,
    },
  );
  const newerConfig = await nodesService.get(a.machine, a.node.node_id);
  loseRead = false;
  const confirmed = await executor.recover(op.id, unknown.revision, {
    connection_id: replacement.id,
    connection_revision: 1,
  });
  assert.equal(confirmed.state, "confirmed");
  assert.equal(writes, 1);
  const bindingService = new DNSBindingsService(f.env, p);
  const updated = await bindingService.read(a.machine, a.node.node_id);
  assert.equal(updated.active!.revision, 2);
  assert.equal(updated.active!.node_revision, op.node_revision);
  assert.deepEqual(
    await nodesService.get(a.machine, a.node.node_id),
    newerConfig,
  );
  assert.equal(updated.active!.connection.id, replacement.id);
  assert.equal(updated.active!.operation_id, op.id);
  assert.equal(updated.active!.records[0].address, "192.0.2.9");
  assert.equal(updated.latest_detached, null);
  const history = await f.db
    .prepare("SELECT * FROM node_domain_binding_history WHERE operation_id=?")
    .bind(initial.id)
    .first<any>();
  assert.equal(history.reason, "updated");
  assert.equal(history.records, original.records);
  await assert.rejects(() =>
    f.db
      .prepare(
        "UPDATE node_domain_binding_history SET reason='manual' WHERE operation_id=?",
      )
      .bind(initial.id)
      .run(),
  );
  await executor.execute(op.id);
  assert.equal(writes, 1);
  const deletion = await previews.preview(a.machine, a.node.node_id, {
    action: "delete",
    node_revision: newerConfig.node.revision,
    connection_id: replacement.id,
    connection_revision: 1,
    binding_operation_id: op.id,
    binding_revision: 2,
  });
  const deleteOp = await executor.repo.prepareMutation(
    p,
    a.machine,
    a.node.node_id,
    deletion.id,
  );
  assert.equal((await executor.execute(deleteOp.id, 1)).state, "confirmed");
  assert.equal(writes, 2);
  const removed = await bindingService.read(a.machine, a.node.node_id);
  assert.equal(removed.active, null);
  assert.equal(removed.latest_detached!.reason, "deleted");
  assert.equal(removed.latest_detached!.records[0].address, "192.0.2.9");
  assert(!JSON.stringify(removed).includes('"version"'));
  await executor.execute(deleteOp.id);
  assert.equal(writes, 2);
  const final = await (await f.request(base, "alice")).json();
  assert.equal(final.operation.kind, "delete");
  assert.equal(final.operation.confirmed_record_count, 0);
  const retried = await f.request(
    base + "/" + deleteOp.id + "/retry",
    "alice",
    "POST",
    {},
    { "If-Match": JSON.stringify(String(final.operation.revision)) },
  );
  assert.equal(retried.status, 200, await retried.clone().text());
  assert.equal((await retried.json()).kind, "delete");
  assert.equal(writes, 2);
});
