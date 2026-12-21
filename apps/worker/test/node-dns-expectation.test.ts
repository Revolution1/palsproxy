import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { nodeDNSObservation,  } from "@palsproxy/contracts";
import { compareDNS } from "../src/domain/node-dns-comparison.ts";
import { circleFixture } from "./fixtures/circle.ts";
import { sharedManagedSource } from "./fixtures/managed-record.ts";
import { NodeDNSService } from "../src/services/node-dns.ts";
import { NodeDNSExpectationsRepository } from "../src/repositories/node-dns-expectations.ts";
import { digest } from "../src/services/setup.ts";
const now = Date.now(),
  mid = crypto.randomUUID(),
  nid = crypto.randomUUID();
const observed = nodeDNSObservation(
  mid,
  nid,
  1,
  {
    machine_id: mid,
    node_id: nid,
    node_revision: 1,
    host: "example.invalid",
    checked_at: new Date(now).toISOString(),
    resolver: "cloudflare-doh",
    mode: "dns",
    literal_ip: null,
    results: [
      {
        type: "A",
        state: "resolved",
        dnssec_verified: false,
        records: [{ address: "192.0.2.1", ttl: 300 }],
        error: null,
      },
      {
        type: "AAAA",
        state: "resolved",
        dnssec_verified: false,
        records: [{ address: "2001:db8::1", ttl: 300 }],
        error: null,
      },
    ],
  },
  now,
);
test("DNS comparison detects unexpected AAAA, canonicalizes IPv6 and never treats stale/partial answers as a match", () => {
  const expected = {
    bound_revision: 1,
    ipv4: ["192.0.2.1"],
    ipv6: ["2001:0db8:0000:0000:0000:0000:0000:0001"],
  };
  assert.equal(compareDNS(expected, observed).state, "match");
  assert.deepEqual(compareDNS({ ...expected, ipv6: [] }, observed), {
    state: "mismatch",
    missing: [],
    unexpected: ["2001:db8::1"],
  });
  assert.deepEqual(
    compareDNS({ ...expected, ipv4: ["192.0.2.2"] }, observed).missing,
    ["192.0.2.2"],
  );
  assert.equal(
    compareDNS({ ...expected, bound_revision: 2 }, observed).state,
    "needs_review",
  );
  assert.equal(
    compareDNS(expected, { ...observed, state: "stale" }).state,
    "unavailable",
  );
  assert.equal(
    compareDNS(expected, {
      ...observed,
      observation: {
        ...observed.observation!,
        results: observed.observation!.results.slice(0, 1),
      },
    }).state,
    "unavailable",
  );
  assert.equal(
    compareDNS({ bound_revision: null, ipv4: [], ipv6: [] }, observed).state,
    "unconfigured",
  );
});
test("expected addresses are guarded, idempotent diagnostic settings independent of runtime config", async (t) => {
  const f = await circleFixture(t),
    id = await sharedManagedSource(f),
    snapshot = await (
      await f.request("/machines/" + id + "/nodes", "alice")
    ).json(),
    node = snapshot.items[0],
    path = `/machines/${id}/nodes/${node.node_id}/dns-expectation`;
  const p = {
    id: f.ids.alice,
    role: "member" as const,
    kind: "session" as const,
    created_at: 100,
    hash: await digest(f.cookies.alice.split("=")[1]),
  };
  const before = (
    await f.db.prepare("SELECT * FROM node_config_versions").all()
  ).results;
  await f.db.exec("DROP TABLE node_dns_expectations");
  await f.db
    .prepare(
      await readFile(
        new URL(
          "../../../packages/database/migrations/0066_node_dns_expectations.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    )
    .run();
  assert.deepEqual(
    (await f.db.prepare("SELECT * FROM node_config_versions").all()).results,
    before,
  );
  const get = async () => await (await f.request(path, "alice")).json();
  assert.equal((await get()).revision, 1);
  assert.equal((await get()).comparison.state, "unconfigured");
  const input = {
      node_revision: 1,
      ipv4: ["192.0.2.1", "192.0.2.1"],
      ipv6: [],
    },
    headers = { "If-Match": '"1"', "Idempotency-Key": crypto.randomUUID() };
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await f.request(path, "alice", "PUT", input, headers)).status,
      200,
    );
  let data = await get();
  assert.equal(data.revision, 2);
  assert.deepEqual(data.ipv4, ["192.0.2.1"]);
  assert.equal(data.comparison.state, "unavailable");
  assert.deepEqual(
    (await f.db.prepare("SELECT * FROM node_config_versions").all()).results,
    before,
  );
  assert.equal(
    (await (await f.request("/machines/" + id, "alice")).json()).revision,
    snapshot.machine_revision,
  );
  await new NodeDNSService(f.env, p, {
    resolve: async () => observed.observation!.results,
  }).check(id, node.node_id);
  assert.equal((await get()).comparison.state, "mismatch");
  const health = await (
    await f.request(`/machines/${id}/nodes/${node.node_id}/health`, "alice")
  ).json();
  assert.equal(
    health.layers.find((r: any) => r.layer === "dns").state,
    "failed",
  );
  assert.equal(health.overall, "attention");
  for (const who of ["owner", "bob"]) {
    assert.equal((await f.request(path, who)).status, 404);
    assert.equal(
      (await f.request(path, who, "PUT", input, { "If-Match": '"2"' })).status,
      409,
    );
  }
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        { ...input, ipv4: ["not-an-ip"] },
        { "If-Match": '"2"' },
      )
    ).status,
    400,
  );
  const key = await f.createKey("alice"),
    kp = {
      ...p,
      kind: "key" as const,
      hash: await digest(key.token),

      policy: {
        ...f.policy,
        machines: { existing_ids: [id], allow_create: false },
      },
    };
  await f.db
    .prepare(
      "UPDATE api_keys SET revoked_at=unixepoch() WHERE token_hash=?",
    )
    .bind(kp.hash)
    .run();
  await assert.rejects(
    new NodeDNSExpectationsRepository(f.db).save(
      kp,
      id,
      node.node_id,
      2,
      input,
    ),
    { code: "revision_conflict" },
  );
  assert.equal(
    (await f.request(path, key.token, "PUT", input, { "If-Match": '"2"' }))
      .status,
    401,
  );
  const writes = await Promise.all(
    ["192.0.2.2", "192.0.2.3"].map((address) =>
      f.request(
        path,
        "alice",
        "PUT",
        { ...input, ipv4: [address] },
        { "If-Match": '"2"' },
      ),
    ),
  );
  assert.deepEqual(writes.map((r) => r.status).sort(), [200, 409]);
  data = await get();
  assert.equal(data.revision, 3);
  assert.equal(
    (await f.request(path, "alice", "PUT", input, headers)).status,
    200,
  );
  assert.deepEqual(await get(), data);
  assert.equal(
    (
      await f.request(
        `/machines/${id}/nodes/${node.node_id}`,
        "alice",
        "PUT",
        { name: "Changed node", node_revision: 1, settings: node.settings },
        { "If-Match": `"${snapshot.machine_revision}"` },
      )
    ).status,
    200,
  );
  assert.deepEqual(await get(), data, "renaming preserves the DNS observation and expected addresses");
  assert.equal(
    (await f.request(
      `/machines/${id}/nodes/${node.node_id}`,
      "alice",
      "PUT",
      { name: "Changed node", node_revision: 1, settings: { ...node.settings, server: "new.example.invalid" } },
      { "If-Match": `"${snapshot.machine_revision + 1}"` },
    )).status,
    200,
  );
  assert.equal((await get()).comparison.state, "needs_review");
  assert.equal(
    (await f.request(path, "alice", "PUT", input, { "If-Match": '"3"' }))
      .status,
    409,
  );
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        { node_revision: 2, ipv4: [], ipv6: [] },
        { "If-Match": '"3"' },
      )
    ).status,
    200,
  );
  assert.equal((await get()).comparison.state, "unconfigured");
  const api = await (await f.request("/openapi.json")).json(),
    put = api.paths["/api/v1/machines/{id}/nodes/{nodeId}/dns-expectation"].put;
  assert(put.requestBody);
  assert(put.parameters.some((p: any) => p.name === "If-Match"));
  assert(put.parameters.some((p: any) => p.name === "Idempotency-Key"));
});
