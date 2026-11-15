import { AgentConfigService } from "../src/services/agent-configs.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { currentMachineCertificateSummary } from "@palsproxy/contracts";
import { circleFixture } from "./fixtures/circle.ts";
import { sharedManagedSource } from "./fixtures/managed-record.ts";
import { digest } from "../src/services/setup.ts";

test("machine inventory aggregates authorized certificate observations without private configuration", async (t) => {
  const f = await circleFixture(t),
    id = await sharedManagedSource(f);
  let snapshot = await (
    await f.request("/machines/" + id + "/nodes", "alice")
  ).json();
  let tlsNode = snapshot.items[0];
  const plain = await f.request(
    `/machines/${id}/nodes`,
    "alice",
    "POST",
    {
      name: "Plain proxy",
      settings: {
        protocol: "http",
        tls_enabled: false,
        listen: "127.0.0.1",
        port: 8080,
        server: "plain.example.invalid",
        server_port: 8080,
      },
    },
    { "If-Match": `"${snapshot.machine_revision}"` },
  );
  assert.equal(plain.status, 201);
  const plainNode = await plain.json();
  snapshot = await (
    await f.request("/machines/" + id + "/nodes", "alice")
  ).json();
  const token = "pm_" + "e".repeat(64),
    boot = crypto.randomUUID(),
    now = Date.now(),
    sample = new Date(now - 40000).toISOString();
  await f.db
    .prepare(
      "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
    )
    .bind(crypto.randomUUID(), id, await digest(token))
    .run();
  await new AgentConfigService(f.env).read("Bearer " + token);
  snapshot = await (
    await f.request("/machines/" + id + "/nodes", "alice")
  ).json();
  tlsNode = snapshot.items.find(
    (node: any) => node.node_id === tlsNode.node_id,
  );
  assert.equal(
    (
      await f.request(
        "/agent/heartbeat",
        "unknown",
        "POST",
        {
          boot_id: boot,
          sequence: 1,
          sampled_at: sample,
          agent_version: "test",
          applied_revision: snapshot.desired_revision,
          core_state: "running",
        },
        { Authorization: "Bearer " + token },
      )
    ).status,
    200,
  );
  const members = (nodeId: string) =>
    snapshot.items
      .find((node: any) => node.node_id === nodeId)
      .member_ids.map((member_id: string) => ({ member_id, active_ips: 0 }));
  const certificate = {
    fingerprint_sha256: "a".repeat(64),
    server_name: "private-certificate.example.invalid",
    not_before: new Date(now - 86400000).toISOString(),
    not_after: new Date(now - 10000).toISOString(),
    trust_store: "system",
  };
  assert.equal(
    (
      await f.request(
        "/agent/presence",
        "unknown",
        "POST",
        {
          boot_id: boot,
          sequence: 1,
          sampled_at: sample,
          applied_revision: snapshot.desired_revision,
          coverage: "core_excludes_loopback",
          nodes: [
            {
              node_id: tlsNode.node_id,
              revision: tlsNode.revision,
              members: members(tlsNode.node_id),
              certificate,
            },
            {
              node_id: plainNode.node_id,
              revision: snapshot.items.find(
                (node: any) => node.node_id === plainNode.node_id,
              ).revision,
              members: members(plainNode.node_id),
            },
          ],
        },
        { Authorization: "Bearer " + token },
      )
    ).status,
    200,
  );
  const response = await f.request("/machines", "alice");
  assert.equal(response.status, 200);
  const body = await response.json(),
    summary = body.items[0].certificate_summary;
  assert.equal(summary.tls_nodes, 1);
  assert.equal(summary.expired, 1);
  assert.equal(summary.unknown, 0);
  assert.equal(summary.unknown_settings, 0);
  assert(summary.valid_until);
  for (const secret of [
    certificate.fingerprint_sha256,
    certificate.server_name,
    "plain.example.invalid",
    "config_ciphertext",
  ])
    assert(!JSON.stringify(body).includes(secret));
  assert.deepEqual(
    (await (await f.request("/machines", "bob")).json()).items,
    [],
  );
  const key = await f.createKey("alice", ["machines:read"], {
    ...f.policy,
    machines: { existing_ids: [id], allow_create: false },
  });
  assert.deepEqual(
    (await (await f.request("/machines", key.token)).json()).items[0]
      .certificate_summary,
    summary,
  );
  const other = await f.createKey("alice", ["machines:read"], {
    ...f.policy,
    machines: { existing_ids: [], allow_create: false },
  });
  assert.deepEqual(
    (await (await f.request("/machines", other.token)).json()).items,
    [],
  );
  const expired = currentMachineCertificateSummary(
    summary,
    Date.parse(summary.valid_until),
  );
  assert.equal(expired.expired, 0);
  assert.equal(expired.unknown, 1);
  // A historical HTTP node without projected TLS settings stays explicitly unknown.
  await f.db
    .prepare("DELETE FROM node_connection_metadata WHERE node_id=?")
    .bind(plainNode.node_id)
    .run();
  const legacy = (await (await f.request("/machines", "alice")).json()).items[0]
    .certificate_summary;
  assert.equal(legacy.unknown_settings, 1);
  assert.equal(legacy.tls_nodes, 1);
  assert.equal(legacy.expired, 1);
  // The normal authenticated Agent read fills historical metadata without reconfiguring.
  await new AgentConfigService(f.env).read("Bearer " + token);
  const hydrated = (await (await f.request("/machines", "alice")).json())
    .items[0];
  assert.equal(hydrated.revision, snapshot.machine_revision);
  assert.equal(hydrated.desired_revision, snapshot.desired_revision);
  assert.equal(hydrated.certificate_summary.unknown_settings, 0);
  assert.equal(hydrated.certificate_summary.expired, 1);
  // A settings change updates the projection in the publication transaction.
  const updated = await f.request(
    `/machines/${id}/nodes/${plainNode.node_id}`,
    "alice",
    "PUT",
    {
      name: "Plain proxy",
      node_revision: snapshot.items.find(
        (node: any) => node.node_id === plainNode.node_id,
      ).revision,
      settings: {
        ...plainNode.settings,
        tls_enabled: true,
        server_name: "plain.example.invalid",
        certificate_ref: "main",
      },
    },
    { "If-Match": `"${snapshot.machine_revision}"` },
  );
  assert.equal(updated.status, 200);
  const after = (await (await f.request("/machines", "alice")).json()).items[0]
    .certificate_summary;
  assert.equal(after.unknown_settings, 0);
  assert.equal(after.tls_nodes, 2);
  assert.equal(after.unknown, 2);
  assert.equal(after.expired, 0);
});
