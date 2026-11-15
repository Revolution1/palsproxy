import { keyCreateSchema } from "@palsproxy/contracts";
import { CredentialService } from "../../src/services/credentials.ts";
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import type { Principal } from "../../src/services/principal.ts";
import { MachineService } from "../../src/services/machines.ts";
import { MachineEnrollmentService } from "../../src/services/machine-enrollment.ts";
import { NodeConfigService } from "../../src/services/node-configs.ts";
import { DNSConnectionsService } from "../../src/services/dns-connections.ts";
import { NodeDNSPreviewsService } from "../../src/services/node-dns-previews.ts";
import { DNSOperationsService } from "../../src/services/dns-operations.ts";
import { DNSBindingsService } from "../../src/services/dns-bindings.ts";
import { DNSMutationPreviewsService } from "../../src/services/dns-mutation-previews.ts";
import { DNSMutationOperationsService } from "../../src/services/dns-mutation-operations.ts";
export async function manualDNSContract(
  t: TestContext,
  provider: "d1" | "supabase_rpc",
) {
  const { env } = await identityDatabase(t, provider);
  env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  await initialize(
    instanceStore(env),
    { siteName: "DNS", ownerName: "Owner", ownerEmail: "dns@example.invalid" },
    "manual-dns-instance",
  );
  const auth = await AuthService.create(env),
    token = await auth.bootstrap(
      "dns@example.invalid",
      "manual-dns-long-password",
      env.SETUP_SECRET!,
    ),
    owner = (await auth.session(token))!;
  const p: Principal = {
    id: owner.id,
    role: "owner",
    kind: "session",
    hash: await digest(token),
    created_at: owner.created_at,
  };
  const machines = new MachineService(env, p),
    machine = await machines.create(
      { name: "DNS Trojan" },
      "manual-dns-machine",
    ),
    enrollment = await machines.issueEnrollment(
      machine.id,
      1,
      "manual-dns-enrollment",
    );
  await new MachineEnrollmentService(env).enroll("Bearer " + enrollment.token, {
    machine_token: "pm_" + (await digest("manual-dns-agent")),
  });
  const node = await new NodeConfigService(env, p).provisionIdempotent(
    machine.id,
    3,
    {
      name: "Trojan",
      settings: {
        protocol: "trojan",
        listen: "127.0.0.1",
        port: 8443,
        server: "node.example.invalid",
        server_port: 443,
        server_name: "node.example.invalid",
        certificate_ref: "main",
      },
    },
    "manual-dns-node-create",
  );
  const connections = new DNSConnectionsService(env, p),
    input = {
      name: "Node DNS",
      provider: "cloudflare",
      zone_id: "a".repeat(32),
      zone_name: "example.invalid",
      names: ["node.example.invalid"],
      token: "manual-dns-fixture-token-123456789",
    };
  const connection = await connections.create(input, "manual-dns-connection");
  assert.deepEqual(
    await connections.create(input, "manual-dns-connection"),
    connection,
  );
  assert.equal((await connections.list("")).items.length, 1);
  const authoritySnapshot = async () => ({
    state: "eligible" as const,
    fingerprint: "a".repeat(64),
    conflicts: [],
  });
  const previews = new NodeDNSPreviewsService(env, p, () => ({
    authoritySnapshot,
    records: async () => [],
  }));
  const preview = await previews.preview(machine.id, node.node_id, {
    node_revision: node.revision,
    connection_id: connection.id,
    connection_revision: 1,
    ipv4: ["192.0.2.1"],
    ipv6: [],
    ttl: 300,
  });
  assert.equal((await previews.read(machine.id, node.node_id)).consumed, false);
  const repo = new DNSOperationsService(env, p).repo,
    op = await repo.prepare(p, machine.id, node.node_id, preview.id),
    evidence = {
      authorityFingerprint: op.authority_fingerprint,
      recordsFingerprint: op.records_fingerprint,
    };
  assert.equal((await previews.read(machine.id, node.node_id)).consumed, true);
  const claims = await Promise.allSettled([
    repo.claimSubmission(p, op.id, 1, evidence),
    repo.claimSubmission(p, op.id, 1, evidence),
  ]);
  assert.equal(claims.filter((x) => x.status === "fulfilled").length, 1);
  await assert.rejects(() => repo.cancelPrepared(p, op.id, 2), {
    code: "revision_conflict",
  });
  await repo.observe(p, op.id, 2, "unconfirmed");
  const restarted = new DNSOperationsService(env, p).repo;
  await assert.rejects(() => restarted.claimSubmission(p, op.id, 3, evidence), {
    code: "revision_conflict",
  });
  const records = preview.changes.map((change, index) => ({
    ...change.after,
    id: String(index + 1).repeat(32),
    version: "confirmed",
  }));
  await assert.rejects(
    () =>
      restarted.completeConfirmed(p, op.id, 3, [
        { ...records[0], content: "192.0.2.9" },
      ]),
    { code: "revision_conflict" },
  );
  await connections.rotate(
    connection.id,
    1,
    { token: "rotated-fixture-token-123456789" },
    "manual-dns-rotate",
  );
  await assert.rejects(
    () => restarted.completeConfirmed(p, op.id, 3, records),
    { code: "revision_conflict" },
  );
  await restarted.completeConfirmed(p, op.id, 3, records, {
    connection_id: connection.id,
    connection_revision: 2,
  });
  const bindings = new DNSBindingsService(env, p);
  let binding = (await bindings.read(machine.id, node.node_id)).active!;
  assert.equal(binding.operation_id, op.id);
  const credentials = new CredentialService(env, p),
    keyInput = keyCreateSchema.parse({
      name: "DNS reader",
      scopes: ["machines:read", "dns:read"],
      resource_policy: {
        groups: { existing_ids: [], allow_create: false },
        members: { existing_ids: [] },
        machines: { existing_ids: [machine.id], allow_create: false },
        dns_connections: { existing_ids: [connection.id], allow_create: false },
      },
      expires_in_days: 1,
    }),
    key = await credentials.createKey(keyInput, "manual-dns-reader-key");
  const kp: Principal = {
    ...p,
    kind: "key",
    hash: await digest(key.token),
    key_id: key.key.id,
    created_at: key.key.created_at,
    scopes: keyInput.scopes,
    policy: keyInput.resource_policy,
  };
  const keyed = new DNSOperationsService(env, kp).repo;
  assert.equal((await keyed.operation(kp, op.id, false)).id, op.id);
  await assert.rejects(() => keyed.operation(kp, op.id), { code: "not_found" });
  await credentials.revokeKey(key.key.id);
  // Exercise the final repository guard with a stale principal, bypassing HTTP authentication.
  await assert.rejects(() => keyed.operation(kp, op.id, false), error =>
    provider === "d1" ? error instanceof Error && error.message.includes("CHECK constraint failed: ok=1") : (error as {code?:string}).code === "forbidden");
  for (const action of ["update", "delete"] as const) {
    const mutation = await new DNSMutationPreviewsService(env, p, () => ({
      authoritySnapshot,
      records: async () => records,
    })).preview(machine.id, node.node_id, {
      action,
      node_revision: node.revision,
      connection_id: connection.id,
      connection_revision: 2,
      binding_operation_id: binding.operation_id,
      binding_revision: binding.revision,
      ...(action === "update"
        ? { ipv4: ["192.0.2.2"], ipv6: [], ttl: 300 }
        : {}),
    });
    const mutations = new DNSMutationOperationsService(env, p).repo,
      change = await mutations.prepareMutation(
        p,
        machine.id,
        node.node_id,
        mutation.id,
      );
    await mutations.claimSubmission(p, change.id, 1, {
      authorityFingerprint: change.authority_fingerprint,
      recordsFingerprint: change.records_fingerprint,
    });
    if (action === "update")
      records[0] = { ...records[0], content: "192.0.2.2", version: "updated" };
    else records.length = 0;
    await mutations.completeMutation(p, change.id, 2, records);
    const status = await bindings.read(machine.id, node.node_id);
    if (action === "update") {
      binding = status.active!;
      assert.equal(binding.revision, 2);
    } else {
      assert.equal(status.active, null);
      assert.equal(status.latest_detached?.reason, "deleted");
    }
  }
  assert.equal(
    (await restarted.latest(p, machine.id, node.node_id))?.kind,
    "delete",
  );
  await connections.revoke(connection.id, 2, "manual-dns-revoke");
  await assert.rejects(() => connections.providerGrant(connection.id, 1), {
    code: "revision_conflict",
  });
}
