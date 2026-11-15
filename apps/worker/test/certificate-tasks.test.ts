import test from "node:test";
import assert from "node:assert/strict";
import { CertificateTasksService } from "../src/services/certificate-tasks.ts";
import { DNSConnectionsService } from "../src/services/dns-connections.ts";
import { digest } from "../src/services/setup.ts";
import { verifyCertificateRequest } from "../src/adapters/certificate-request.ts";
import type { Principal } from "../src/services/principal.ts";
import { fixture, csr } from "./fixtures/certificate-task.ts";
test("certificate tasks persist fixed intent, serialize preparation, accept one CSR and release only on cancellation", async (t) => {
  const { f, machine, node, p, hash, input, svc } = await fixture(t);
  const [first, retry] = await Promise.all([
    svc.create(p, machine, node.node_id, input),
    svc.create(p, machine, node.node_id, input),
  ]);
  assert.deepEqual(first, retry);
  assert.equal(first.state, "awaiting_csr");
  assert.equal(first.server_name, node.settings.server_name);
  assert.equal(first.authorization_current, true);
  assert.equal("csr_pem" in first, false);
  assert.equal("creator_key_hash" in first, false);
  await assert.rejects(
    svc.create(p, machine, node.node_id, {
      ...input,
      request_id: crypto.randomUUID(),
    }),
  );
  const raw = await csr(first);
  await Promise.all([svc.submitCSR(hash, raw), svc.submitCSR(hash, raw)]);
  const saved = await new CertificateTasksService(f.env).repo.read(
    p,
    machine,
    node.node_id,
    input.request_id,
  );
  assert.equal(saved.state, "csr_ready");
  assert.equal(saved.revision, 2);
  assert.equal(saved.csr_sha256, raw.csr_sha256);
  await assert.rejects(svc.submitCSR(hash, await csr(first)));
  await assert.rejects(
    f.db
      .prepare("UPDATE certificate_tasks SET server_name=? WHERE id=?")
      .bind("other.example.invalid", input.request_id)
      .run(),
  );
  await assert.rejects(
    svc.repo.cancel(p, machine, node.node_id, input.request_id, 1),
  );
  await svc.repo.cancel(p, machine, node.node_id, input.request_id, 2);
  await svc.repo.cancel(p, machine, node.node_id, input.request_id, 2);
  assert.equal(
    (await svc.repo.read(p, machine, node.node_id, input.request_id))
      .authorization_current,
    false,
  );
  await assert.rejects(svc.submitCSR(hash, raw));
  await assert.rejects(svc.create(p, machine, node.node_id, input));
  assert.equal(
    (
      await svc.create(p, machine, node.node_id, {
        ...input,
        request_id: crypto.randomUUID(),
      })
    ).state,
    "awaiting_csr",
  );
});
test("certificate tasks reject foreign owners and agents and recheck revocation after signature work", async (t) => {
  const { f, machine, node, p, hash, input, svc } = await fixture(t);
  const owner: Principal = {
    ...p,
    id: f.ids.owner,
    role: "owner",
    hash: await digest(f.cookies.owner.split("=")[1]),
  };
  await assert.rejects(svc.create(owner, machine, node.node_id, input));
  const task = await svc.create(p, machine, node.node_id, input),
    raw = await csr(task);
  await assert.rejects(
    svc.repo.read(owner, machine, node.node_id, input.request_id),
  );
  await assert.rejects(svc.submitCSR("b".repeat(64), raw));
  const expected = await svc.repo.agentIntent(hash, input.request_id),
    verified = await verifyCertificateRequest(raw, expected);
  await f.db
    .prepare(
      "UPDATE machine_credentials SET revoked_at=unixepoch() WHERE token_hash=?",
    )
    .bind(hash)
    .run();
  await assert.rejects(svc.repo.attach(hash, expected, verified));
  assert.equal(
    (await svc.repo.read(p, machine, node.node_id, input.request_id)).state,
    "awaiting_csr",
  );
});
test("stale node and DNS authority cannot accept a CSR; invalid tasks remain visible and cancellable", async (t) => {
  const { f, machine, node, p, hash, input, svc, dns } = await fixture(t);
  const task = await svc.create(p, machine, node.node_id, input),
    raw = await csr(task);
  const expected = await svc.repo.agentIntent(hash, input.request_id),
    verified = await verifyCertificateRequest(raw, expected);
  await f.db
    .prepare("UPDATE node_instances SET paused=1 WHERE id=?")
    .bind(node.node_id)
    .run();
  await assert.rejects(svc.repo.attach(hash, expected, verified));
  assert.equal(
    (await svc.repo.read(p, machine, node.node_id, input.request_id))
      .authorization_current,
    false,
  );
  await f.db
    .prepare("UPDATE node_instances SET paused=0 WHERE id=?")
    .bind(node.node_id)
    .run();
  await new DNSConnectionsService(f.env, p).revoke(
    dns.id,
    1,
    "certificate-task-revoke",
  );
  await assert.rejects(svc.repo.attach(hash, expected, verified));
  await svc.repo.cancel(p, machine, node.node_id, input.request_id, 1);
  assert.equal(
    (await svc.repo.read(p, machine, node.node_id, input.request_id)).state,
    "cancelled",
  );
});
test("creator Key grants are rechecked from the database before Agent submission", async (t) => {
  const { f, machine, node, p, hash, input, svc, dns } = await fixture(t);
  const key = await f.createKey(
    "alice",
    ["machines:read", "machines:write", "dns:read", "dns:write"],
    {
      ...f.policy,
      machines: { existing_ids: [machine], allow_create: false },
      dns_connections: { existing_ids: [dns.id], allow_create: false },
    },
  );
  const kp: Principal = {
    ...p,
    kind: "key",
    key_id: key.key.id,
    hash: await digest(key.token),
  };
  const task = await svc.create(kp, machine, node.node_id, input),
    raw = await csr(task);
  const expected = await svc.repo.agentIntent(hash, input.request_id),
    verified = await verifyCertificateRequest(raw, expected);
  await f.db
    .prepare("UPDATE api_keys SET scopes=? WHERE id=?")
    .bind(JSON.stringify(["machines:read", "dns:read"]), key.key.id)
    .run();
  await assert.rejects(svc.repo.attach(hash, expected, verified));
  await assert.rejects(svc.create(kp, machine, node.node_id, input));
  assert.equal(
    (await svc.repo.read(p, machine, node.node_id, input.request_id))
      .authorization_current,
    false,
  );
  await svc.repo.cancel(p, machine, node.node_id, input.request_id, 1);
});

test("certificate tasks cannot follow a changed node name/version", async (t) => {
  const { f, machine, node, p, hash, input, svc } = await fixture(t);
  const task = await svc.create(p, machine, node.node_id, input),
    raw = await csr(task);
  const expected = await svc.repo.agentIntent(hash, input.request_id),
    verified = await verifyCertificateRequest(raw, expected);
  const { NodeConfigService } = await import("../src/services/node-configs.ts");
  const configs = new NodeConfigService(f.env, p),
    current = await configs.get(machine, node.node_id);
  await configs.update(machine, node.node_id, current.machine_revision, {
    name: node.name,
    settings: { ...node.settings, server_name: "new.example.invalid" },
    member_ids: node.member_ids,
    node_revision: node.revision,
  });
  await assert.rejects(svc.repo.attach(hash, expected, verified));
  const invalid = await svc.repo.read(
    p,
    machine,
    node.node_id,
    input.request_id,
  );
  assert.equal(invalid.server_name, "example.invalid");
  assert.equal(invalid.authorization_current, false);
  await svc.repo.cancel(p, machine, node.node_id, input.request_id, 1);
});

test("expired certificate preparation is rejected independently of otherwise valid grants", async (t) => {
  const { f, machine, node, p, hash, input, svc } = await fixture(t);
  await svc.create(p, machine, node.node_id, input);
  await svc.repo.cancel(p, machine, node.node_id, input.request_id, 1);
  // A historical, already-expired preparation fixture. It never reached a CA.
  const expired = crypto.randomUUID();
  await f.db
    .prepare(
      `INSERT INTO certificate_tasks(id,owner_id,machine_id,node_id,node_revision,connection_id,connection_revision,server_name,environment,creator_key_hash,state,revision,created_at,expires_at,updated_at)
 SELECT ?,owner_id,machine_id,node_id,node_revision,connection_id,connection_revision,server_name,environment,NULL,'awaiting_csr',1,unixepoch()-7200,unixepoch()-3600,unixepoch()-7200 FROM certificate_tasks WHERE id=?`,
    )
    .bind(expired, input.request_id)
    .run();
  assert.equal(
    (await svc.repo.read(p, machine, node.node_id, expired))
      .authorization_current,
    false,
  );
  await assert.rejects(svc.repo.agentIntent(hash, expired));
  await svc.repo.cancel(p, machine, node.node_id, expired, 1);
});
