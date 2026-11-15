import { seedHeartbeat } from "./fixtures/observation.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { issued } from "./fixtures/issued-certificate.ts";
import { AgentIssuedCertificatesRepository } from "../src/repositories/agent-issued-certificates.ts";

test("actual Worker delivers only the authenticated machine's current issued certificate without issuer secrets", async (t) => {
  const x = await issued(t, true);
  const request = (path: string, token = x.token) =>
    x.f.request("/agent/issued-certificates" + path, "", "GET", undefined, {
      Authorization: "Bearer " + token,
    });
  let r = await request("");
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(r.headers.get("cache-control"), "no-store");
  const listing = await r.json();
  assert.equal(listing.machine_id, x.machine);
  assert.equal(listing.items.length, 1);
  assert.equal("chain_pem" in listing.items[0], false);
  r = await request("/" + x.input.request_id);
  assert.equal(r.status, 200, await r.clone().text());
  const result = await r.json();
  const { order_url, certificate_url, ...expected } = x.certificate;
  assert.deepEqual(result, expected);
  assert.equal((await request("/" + crypto.randomUUID())).status, 404);
  assert.equal((await request("", "pm_" + "0".repeat(64))).status, 401);
  await x.f.db
    .prepare("UPDATE node_instances SET paused=1 WHERE id=?")
    .bind(x.node.node_id)
    .run();
  assert.equal((await request("/" + x.input.request_id)).status, 404);
  assert.deepEqual((await (await request("")).json()).items, []);
});
test("delivery rechecks credential and DNS authorization at the final database read", async (t) => {
  const x = await issued(t);
  const repo = new AgentIssuedCertificatesRepository(x.env.DB);
  await assert.rejects(
    repo.read(x.hash, crypto.randomUUID(), x.input.request_id),
  );
  await x.f.db
    .prepare(
      "UPDATE dns_connections SET status='revoked',token_sealed=NULL WHERE id=?",
    )
    .bind(x.dns.id)
    .run();
  assert.deepEqual((await repo.pending(x.hash, x.machine)).items, []);
  await assert.rejects(repo.read(x.hash, x.machine, x.input.request_id));
  await x.f.db
    .prepare(
      "UPDATE machine_credentials SET revoked_at=unixepoch() WHERE token_hash=?",
    )
    .bind(x.hash)
    .run();
  await assert.rejects(repo.pending(x.hash, x.machine), {
    code: "authentication_required",
  });
});
test("received acknowledgements retain original facts and never deploy a certificate", async (t) => {
  const x = await issued(t, true);
  const input = {
    request_id: x.input.request_id,
    csr_sha256: x.certificate.csr_sha256,
    fingerprint_sha256: x.certificate.fingerprint_sha256,
  };
  const send = (body: unknown) =>
    x.f.request(
      "/agent/issued-certificates/" + input.request_id + "/received",
      "",
      "POST",
      body,
      { Authorization: "Bearer " + x.token },
    );
  const machine = () =>
    x.f.db
      .prepare("SELECT revision,desired_revision FROM machines WHERE id=?")
      .bind(x.machine)
      .first();
  const before = await machine();
  let r = await send(input);
  assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual(await r.json(), { ...input, state: "received" });
  const row = () =>
    x.f.db
      .prepare("SELECT * FROM certificate_receipts WHERE request_id=?")
      .bind(input.request_id)
      .first();
  const original = await row();
  assert.equal((await send(input)).status, 200);
  assert.deepEqual(await row(), original);
  assert.deepEqual(await machine(), before);
  assert.equal(
    (await send({ ...input, fingerprint_sha256: "c".repeat(64) })).status,
    409,
  );
  await assert.rejects(
    x.f.db
      .prepare("DELETE FROM certificate_receipts WHERE request_id=?")
      .bind(input.request_id)
      .run(),
  );
  await x.f.db
    .prepare("UPDATE node_instances SET paused=1 WHERE id=?")
    .bind(x.node.node_id)
    .run();
  assert.equal((await send(input)).status, 409);
  assert.deepEqual(await row(), original);
});
test("deployment selection requires received material and pins the machine configuration once", async (t) => {
  const x = await issued(t);
  const { CertificateDeploymentsRepository } =
    await import("../src/repositories/certificate-deployments.ts");
  const { AgentConfigService } =
    await import("../src/services/agent-configs.ts");
  const repo = new CertificateDeploymentsRepository(x.env.DB);
  // Isolate deployment selection from automatic membership reconciliation.
  await x.f.db
    .prepare("UPDATE node_instances SET sharing_managed=0 WHERE id=?")
    .bind(x.node.node_id)
    .run();
  const machine = () =>
    x.f.db
      .prepare("SELECT revision,desired_revision FROM machines WHERE id=?")
      .bind(x.machine)
      .first<{ revision: number; desired_revision: number }>();
  const before = (await machine())!;
  await assert.rejects(
    repo.select(
      x.p,
      x.machine,
      x.node.node_id,
      x.input.request_id,
      before.revision,
    ),
  );
  assert.deepEqual(await machine(), before);
  const receipt = {
    request_id: x.input.request_id,
    csr_sha256: x.certificate.csr_sha256,
    fingerprint_sha256: x.certificate.fingerprint_sha256,
  };
  await new AgentIssuedCertificatesRepository(x.env.DB).received(
    x.hash,
    x.machine,
    x.input.request_id,
    receipt,
  );
  await assert.rejects(
    repo.select(
      x.p,
      x.machine,
      x.node.node_id,
      x.input.request_id,
      before.revision + 1,
    ),
  );
  assert.deepEqual(await machine(), before);
  await repo.select(
    x.p,
    x.machine,
    x.node.node_id,
    x.input.request_id,
    before.revision,
  );
  assert.deepEqual(await machine(), {
    revision: before.revision + 1,
    desired_revision: before.desired_revision + 1,
  });
  const config = await new AgentConfigService(x.env).read("Bearer " + x.token);
  assert.equal(config.revision, before.desired_revision + 1);
  assert.deepEqual(
    config.nodes.find((n) => n.node_id === x.node.node_id)?.issued_certificate,
    receipt,
  );
  await assert.rejects(
    repo.select(
      x.p,
      x.machine,
      x.node.node_id,
      x.input.request_id,
      before.revision + 1,
    ),
  );
  assert.equal(
    (await machine())!.desired_revision,
    before.desired_revision + 1,
  );
  await assert.rejects(
    x.f.db
      .prepare("DELETE FROM certificate_deployments WHERE request_id=?")
      .bind(x.input.request_id)
      .run(),
  );
  // DNS credential revocation does not silently change an authorized runtime revision.
  await x.f.db
    .prepare(
      "UPDATE dns_connections SET status='revoked',token_sealed=NULL WHERE id=?",
    )
    .bind(x.dns.id)
    .run();
  const retained = await new AgentConfigService(x.env).read(
    "Bearer " + x.token,
  );
  assert.deepEqual(
    retained.nodes.find((n) => n.node_id === x.node.node_id)
      ?.issued_certificate,
    receipt,
  );
});
test("member deployment API reports intent, replays without writes, and denies other members", async (t) => {
  const x = await issued(t, true);
  const doc = await (await x.f.request("/openapi.json", "alice")).json();
  const operation =
    doc.paths[
      "/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/{taskId}/deployment"
    ];
  assert.equal(operation.post.operationId, "selectCertificateDeployment");
  assert.deepEqual(operation.get["x-required-scopes"], [
    "machines:read",
    "dns:read",
  ]);
  assert.deepEqual(operation.post["x-required-scopes"], [
    "machines:read",
    "machines:write",
    "dns:write",
  ]);
  assert.ok(
    operation.post.parameters.some(
      (p: any) => p.name === "If-Match" && p.required,
    ),
  );
  assert.ok(doc.components.schemas.CertificateDeployment);
  assert.ok(
    doc.paths["/api/v1/agent/issued-certificates/{taskId}/received"].post
      .requestBody,
  );
  const path = `/machines/${x.machine}/nodes/${x.node.node_id}/certificate-tasks/${x.input.request_id}/deployment`;
  let r = await x.f.request(path, "alice");
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(r.headers.get("cache-control"), "no-store");
  const pending = await r.json();
  assert.equal(pending.received_at, null);
  assert.equal(pending.deployment, null);
  assert.equal((await x.f.request(path, "bob")).status, 404);
  const m = await x.f.db
    .prepare("SELECT revision FROM machines WHERE id=?")
    .bind(x.machine)
    .first<{ revision: number }>();
  const headers = { "If-Match": `"${m!.revision}"` };
  assert.equal(
    (await x.f.request(path, "alice", "POST", undefined, headers)).status,
    409,
  );
  const receipt = {
    request_id: x.input.request_id,
    csr_sha256: x.certificate.csr_sha256,
    fingerprint_sha256: x.certificate.fingerprint_sha256,
  };
  await new AgentIssuedCertificatesRepository(x.env.DB).received(
    x.hash,
    x.machine,
    x.input.request_id,
    receipt,
  );
  assert.equal((await x.f.request(path, "alice", "POST")).status, 400);
  r = await x.f.request(path, "alice", "POST", undefined, headers);
  assert.equal(r.status, 200, await r.clone().text());
  const selected = await r.json();
  assert.ok(selected.received_at);
  assert.equal(selected.deployment.selected, true);
  assert.equal(selected.deployment.configuration_current, true);
  assert.equal("loaded" in selected.deployment, false);
  assert.equal("fingerprint_sha256" in selected, false);
  assert.equal("chain_pem" in selected, false);
  const before = await x.f.db
    .prepare("SELECT revision,desired_revision FROM machines WHERE id=?")
    .bind(x.machine)
    .first();
  r = await x.f.request(path, "alice", "POST", undefined, headers);
  assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual(await r.json(), selected);
  assert.deepEqual(
    await x.f.db
      .prepare("SELECT revision,desired_revision FROM machines WHERE id=?")
      .bind(x.machine)
      .first(),
    before,
  );
  assert.equal(
    (await x.f.request(path, "bob", "POST", undefined, headers)).status,
    404,
  );
});
test("loading confirmation matches live applied identity and rejects mismatched reports atomically", async (t) => {
  const x = await issued(t);
  const { CertificateDeploymentsRepository } =
    await import("../src/repositories/certificate-deployments.ts");
  const { AgentPresenceRepository } =
    await import("../src/repositories/agent-presence.ts");
  const deploy = new CertificateDeploymentsRepository(x.env.DB);
  const receipt = {
    request_id: x.input.request_id,
    csr_sha256: x.certificate.csr_sha256,
    fingerprint_sha256: x.certificate.fingerprint_sha256,
  };
  await new AgentIssuedCertificatesRepository(x.env.DB).received(
    x.hash,
    x.machine,
    x.input.request_id,
    receipt,
  );
  const m = (await x.f.db
    .prepare("SELECT revision FROM machines WHERE id=?")
    .bind(x.machine)
    .first<{ revision: number }>())!;
  await deploy.select(
    x.p,
    x.machine,
    x.node.node_id,
    x.input.request_id,
    m.revision,
  );
  const selected = await deploy.read(
    x.p,
    x.machine,
    x.node.node_id,
    x.input.request_id,
  );
  const now = Date.parse("2026-11-05T01:00:00Z"),
    sampled = new Date(now).toISOString();
  const members = await x.f.db
    .prepare(
      "SELECT member_id FROM node_version_members WHERE node_id=? AND revision=?",
    )
    .bind(x.node.node_id, x.input.node_revision)
    .all<{ member_id: string }>();
  const observation = {
    fingerprint_sha256: receipt.fingerprint_sha256,
    issued_request: {
      request_id: receipt.request_id,
      csr_sha256: receipt.csr_sha256,
    },
    server_name: x.certificate.server_name,
    not_before: x.certificate.not_before,
    not_after: x.certificate.not_after,
    reload_state: "loaded",
    trust_store: "local",
  };
  const snapshot = {
    boot_id: crypto.randomUUID(),
    sequence: 1,
    applied_revision: selected.deployment!.desired_revision,
    sampled_at: sampled,
    coverage: "core_excludes_loopback",
    nodes: [
      {
        node_id: x.node.node_id,
        revision: x.input.node_revision,
        members: members.results.map((m) => ({ ...m, active_ips: 0 })),
        certificate: observation,
      },
    ],
  };
  const heartbeat = {
    ...snapshot,
    core_state: "running",
    agent_version: "test",
  };
  await seedHeartbeat(x.f.db,x.machine,JSON.stringify(heartbeat),sampled);
  const presence = new AgentPresenceRepository(x.env.DB);
  await presence.receive(x.hash, snapshot, now);
  const read = (at = now) =>
    deploy.read(x.p, x.machine, x.node.node_id, x.input.request_id, false, at);
  assert.equal((await read()).loading.state, "loaded");
  assert.equal((await read(now + 90001)).loading.state, "stale");
  const original = await x.f.db
    .prepare("SELECT payload FROM machine_presence_runtime WHERE machine_id=?")
    .bind(x.machine)
    .first();
  let sequence = 1;
  for (const bad of [
    {
      ...observation,
      issued_request: {
        ...observation.issued_request,
        request_id: crypto.randomUUID(),
      },
    },
    {
      ...observation,
      issued_request: {
        ...observation.issued_request,
        csr_sha256: "e".repeat(64),
      },
    },
    { ...observation, fingerprint_sha256: "e".repeat(64) },
    { ...observation, reload_state: "retained_previous" },
    { ...observation, not_after: "2027-12-05T00:00:00Z" },
  ]) {
    sequence++;
    await seedHeartbeat(x.f.db,x.machine,{ ...heartbeat, sequence },sampled);
    await assert.rejects(
      presence.receive(
        x.hash,
        {
          ...snapshot,
          sequence,
          nodes: [{ ...snapshot.nodes[0], certificate: bad }],
        },
        now,
      ),
      { code: "presence_conflict" },
    );
  }
  assert.deepEqual(
    await x.f.db
      .prepare("SELECT payload FROM machine_presence_runtime WHERE machine_id=?")
      .bind(x.machine)
      .first(),
    original,
  );
  await presence.receive(x.hash, { ...snapshot, sequence }, now);
  assert.equal((await read()).loading.state, "loaded");
  await seedHeartbeat(x.f.db,x.machine,{ ...heartbeat, boot_id:crypto.randomUUID() },sampled);
  assert.equal((await read()).loading.state, "unavailable");
});
test("progress API is read-only and exposes safe user stages without issuer or key material", async (t) => {
  const x = await issued(t, true);
  const path = `/machines/${x.machine}/nodes/${x.node.node_id}/certificate-tasks/${x.input.request_id}/progress`;
  const before = await x.f.db
    .prepare("SELECT revision,desired_revision FROM machines WHERE id=?")
    .bind(x.machine)
    .first();
  let r = await x.f.request(path, "alice");
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(r.headers.get("cache-control"), "no-store");
  const result = await r.json();
  assert.equal(result.phase, "awaiting_receipt");
  assert.equal(result.unresolved_external, false);
  assert.deepEqual(
    Object.keys(result).sort(),
    [
      "request_id",
      "machine_id",
      "node_id",
      "node_revision",
      "phase",
      "attention",
      "cleanup",
      "authorization_current",
      "unresolved_external",
      "loading",
    ].sort(),
  );
  assert.equal((await x.f.request(path, "bob")).status, 404);
  await new AgentIssuedCertificatesRepository(x.env.DB).received(
    x.hash,
    x.machine,
    x.input.request_id,
    {
      request_id: x.input.request_id,
      csr_sha256: x.certificate.csr_sha256,
      fingerprint_sha256: x.certificate.fingerprint_sha256,
    },
  );
  r = await x.f.request(path, "alice");
  assert.equal((await r.json()).phase, "ready_to_deploy");
  assert.deepEqual(
    await x.f.db
      .prepare("SELECT revision,desired_revision FROM machines WHERE id=?")
      .bind(x.machine)
      .first(),
    before,
  );
  const doc = await (await x.f.request("/openapi.json", "alice")).json();
  const operation =
    doc.paths[
      "/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/{taskId}/progress"
    ].get;
  assert.deepEqual(operation["x-required-scopes"], [
    "machines:read",
    "dns:read",
  ]);
  assert.equal(operation.operationId, "getCertificateProgress");
  assert.ok(doc.components.schemas.CertificateProgress);
});
