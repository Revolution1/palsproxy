import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { DNSConnectionsService } from "../src/services/dns-connections.ts";
import { digest } from "../src/services/setup.ts";
const token = "fixture-cloudflare-token-123456789",
  next = "rotated-cloudflare-token-123456789";
const input = {
  name: "Node DNS",
  provider: "cloudflare",
  zone_id: "a".repeat(32),
  zone_name: "Example.COM",
  names: ["NODE.example.com", "node.example.com"],
  token,
};
test("DNS connections encrypt version-bound tokens, preserve receipts and revoke without exposing secrets", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  await f.db
    .prepare(
      "INSERT INTO operation_receipts(id,request_hash,resource_kind,resource_id,response_json,created_at,expires_at) VALUES(?,?,?,?,?,?,?)",
    )
    .bind(
      "dns-migration-sentinel",
      "fixture-hash",
      "subscription_generation",
      crypto.randomUUID(),
      "{}",
      1,
      Math.floor(Date.now() / 1000) + 3600,
    )
    .run();
  const before = (
    await f.db.prepare("SELECT * FROM operation_receipts ORDER BY id").all()
  ).results;
  await f.db.prepare("DROP TABLE dns_connections").run();
  const migration = await readFile(
    new URL(
      "../../../packages/database/migrations/0067_dns_connections.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migration
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean))
    await f.db.prepare(statement).run();
  assert.deepEqual(
    (await f.db.prepare("SELECT * FROM operation_receipts ORDER BY id").all())
      .results,
    before,
  );
  // Restore the later DNS authority columns after this deliberate legacy-table rebuild.
  await f.db.prepare("ALTER TABLE dns_connections ADD COLUMN site_node_id TEXT REFERENCES node_instances(id)").run();
  await f.db.prepare("CREATE UNIQUE INDEX dns_connections_site_node ON dns_connections(site_node_id) WHERE site_node_id IS NOT NULL").run();
  const key = "dns-create-request-0001";
  const created = await f.request("/dns-connections", "alice", "POST", input, {
    "Idempotency-Key": key,
  });
  assert.equal(created.status, 201);
  const { id } = await created.json(),
    path = "/dns-connections/" + id;
  assert.deepEqual(
    await (
      await f.request("/dns-connections", "alice", "POST", input, {
        "Idempotency-Key": key,
      })
    ).json(),
    { id },
  );
  const p = {
    id: f.ids.alice,
    role: "member" as const,
    kind: "session" as const,
    created_at: Math.floor(Date.now() / 1000),
    hash: await digest(f.cookies.alice.split("=")[1]),
  };
  const service = new DNSConnectionsService(f.env, p);
  assert.equal((await service.providerGrant(id, 1)).token, token);
  const safe = await (await f.request(path, "alice")).json();
  assert.equal(safe.verification, "not_checked");
  assert.deepEqual(safe.names, ["node.example.com"]);
  assert.equal(JSON.stringify(safe).includes(token), false);
  assert.equal(Object.hasOwn(safe, "token_sealed"), false);
  const row = await f.db
    .prepare("SELECT * FROM dns_connections WHERE id=?")
    .bind(id)
    .first();
  assert(!JSON.stringify(row).includes(token));
  const receipts = await f.db.prepare("SELECT * FROM operation_receipts").all();
  assert(!JSON.stringify(receipts.results).includes(token));
  const receipt = await f.db
    .prepare("SELECT request_hash FROM operation_receipts WHERE resource_id=?")
    .bind(id)
    .first();
  assert.notEqual(
    receipt!.request_hash,
    await digest(
      JSON.stringify({
        ...input,
        zone_name: "example.com",
        names: ["node.example.com"],
      }),
    ),
  );
  for (const who of ["bob", "owner"]) {
    assert.equal((await f.request(path, who)).status, 404);
    assert.equal(
      (
        await f.request(
          path + "/credential",
          who,
          "PUT",
          { token: next },
          { "If-Match": '"1"' },
        )
      ).status,
      409,
    );
  }
  assert.equal(
    (
      await f.request(
        path + "/credential",
        "alice",
        "PUT",
        { token: next },
        { "If-Match": '"1"', "Idempotency-Key": "dns-rotate-request-1" },
      )
    ).status,
    200,
  );
  await assert.rejects(() => service.providerGrant(id, 1));
  assert.equal((await service.providerGrant(id, 2)).token, next);
  assert.equal(
    (
      await f.request(
        path + "/credential",
        "alice",
        "PUT",
        { token: next },
        { "If-Match": '"1"', "Idempotency-Key": "dns-rotate-request-1" },
      )
    ).status,
    200,
  );
  const row2 = await f.db
    .prepare("SELECT token_sealed FROM dns_connections WHERE id=?")
    .bind(id)
    .first();
  await f.db
    .prepare("UPDATE dns_connections SET token_sealed=? WHERE id=?")
    .bind(row!.token_sealed, id)
    .run();
  await assert.rejects(() => service.providerGrant(id, 2));
  await f.db
    .prepare("UPDATE dns_connections SET token_sealed=? WHERE id=?")
    .bind(row2!.token_sealed, id)
    .run();
  const revokeKey = "dns-revoke-request-1";
  assert.equal(
    (
      await f.request(
        path + "/revoke",
        "alice",
        "POST",
        {},
        { "If-Match": '"2"', "Idempotency-Key": revokeKey },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await f.request(
        path + "/revoke",
        "alice",
        "POST",
        {},
        { "If-Match": '"2"', "Idempotency-Key": revokeKey },
      )
    ).status,
    200,
  );
  await assert.rejects(() => service.providerGrant(id, 3));
  assert.equal(
    (await f.db
      .prepare("SELECT token_sealed FROM dns_connections WHERE id=?")
      .bind(id)
      .first())!.token_sealed,
    null,
  );
  assert.equal(
    (
      await f.request("/dns-connections", "alice", "POST", input, {
        "Idempotency-Key": key,
      })
    ).status,
    409,
  );
  const events = await f.db
    .prepare("SELECT * FROM audit_events WHERE resource_id=?")
    .bind(id)
    .all();
  assert(!JSON.stringify(events.results).includes(token));
  assert.deepEqual(events.results.map((e: any) => e.action).sort(), [
    "dns_connection.created",
    "dns_connection.revoked",
    "dns_connection.rotated",
  ]);
  const api = await (await f.request("/openapi.json", "alice")).json();
  const createOperation = api.paths["/api/v1/dns-connections"].post;
  assert(createOperation.responses["201"]);
  assert.equal(createOperation["x-required-scope"], "dns:write");
  assert.equal(
    createOperation.requestBody.content["application/json"].schema.properties
      .token.writeOnly,
    true,
  );
  const rotateOperation =
    api.paths["/api/v1/dns-connections/{id}/credential"].put;
  for (const header of ["If-Match", "Idempotency-Key"])
    assert(
      rotateOperation.parameters.some(
        (p: any) => p.name === header && p.required,
      ),
    );
  const list = await (await f.request("/dns-connections", "alice")).json();
  assert.deepEqual(
    list.items.map((item: any) => item.id),
    [id],
  );
  assert.equal(JSON.stringify(list).includes(token), false);
  assert.deepEqual(
    (await (await f.request("/dns-connections", "bob")).json()).items,
    [],
  );
  assert.throws(
    () =>
      new DNSConnectionsService(f.env, { ...p, kind: "subscription" } as any),
  );
});
test("DNS API keys require current explicit grants and creation extends only the issuing key", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const key = await f.createKey("alice", ["dns:read", "dns:write"], {
    ...f.policy,
    dns_connections: { existing_ids: [], allow_create: true },
  });
  const headers = { Authorization: "Bearer " + key.token };
  const response = await f.request(
    "/dns-connections",
    "unknown",
    "POST",
    input,
    headers,
  );
  assert.equal(response.status, 201);
  const { id } = await response.json(),
    path = "/dns-connections/" + id;
  assert.equal(
    (await f.request(path, "unknown", "GET", undefined, headers)).status,
    200,
  );
  const limited = await f.createKey("alice", ["dns:read", "dns:write"], {
    ...f.policy,
    dns_connections: { existing_ids: [], allow_create: false },
  });
  assert.equal(
    (
      await f.request(path, "unknown", "GET", undefined, {
        Authorization: "Bearer " + limited.token,
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await f.request("/dns-connections", "unknown", "POST", input, {
        Authorization: "Bearer " + limited.token,
      })
    ).status,
    409,
  );
  const p = {
    id: f.ids.alice,
    role: "member" as const,
    kind: "key" as const,
    hash: await digest(key.token),
    created_at: 100,
  };
  const service = new DNSConnectionsService(f.env, p);
  const requests = await Promise.all(
    [
      service.rotate(id, 1, { token: next }, "dns-concurrent-rotate-1"),
      service.rotate(
        id,
        1,
        { token: "other-fixture-token-123456789" },
        "dns-concurrent-rotate-2",
      ),
    ].map((p) =>
      p.then(
        () => 200,
        (e) => e.status,
      ),
    ),
  );
  assert.deepEqual(requests.sort(), [200, 409]);
  await f.db
    .prepare("UPDATE api_keys SET scopes=? WHERE token_hash=?")
    .bind('["dns:read"]', p.hash)
    .run();
  await assert.rejects(() => service.providerGrant(id, 2));
  await assert.rejects(() =>
    service.rotate(id, 2, { token: next }, "dns-stale-key-rotate-1"),
  );
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.dns_connections.existing_ids',json('[]')) WHERE token_hash=?",
    )
    .bind(p.hash)
    .run();
  await assert.rejects(() => service.read(id));
  assert.equal(
    (await f.request(path, "unknown", "GET", undefined, headers)).status,
    404,
  );
});
