import { agentConfigStores } from "../../src/repositories/agent-config-store.ts";
import { seal, unseal } from "../../src/crypto/secrets.ts";
import { OperationsService } from "../../src/services/operations.ts";
import { MachineTrafficService } from "../../src/services/machine-traffic.ts";
import { ResourceHistoryService } from "../../src/services/resource-history.ts";
import { StorageRetentionService } from "../../src/services/storage-retention.ts";
import { ResourceHistoryRepository } from "../../src/repositories/resource-history.ts";
import { PgMachineHistory } from "../../src/repositories/postgres/machine-history.ts";
import { AgentUsageService } from "../../src/services/agent-usage.ts";
import { MachineUsageService } from "../../src/services/machine-usage.ts";
import { MachinePresenceService } from "../../src/services/machine-presence.ts";
import { certificateWorkflowStore } from "../../src/repositories/certificate-workflow-store.ts";
import { CertificateRenewalsService } from "../../src/services/certificate-renewals.ts";
import { certificateRenewalAt } from "../../src/domain/certificate-renewal.ts";
import { NativeAcmeOrdersRepository } from "../../src/repositories/native-acme-orders.ts";
import { NativeAcmeActionsRepository } from "../../src/repositories/native-acme-actions.ts";
import { NativeCertificateAdmissionsRepository } from "../../src/repositories/native-certificate-admissions.ts";
import { MachineCertificatesService } from "../../src/services/machine-certificates.ts";
import { CertificateDeploymentsService } from "../../src/services/certificate-deployments.ts";
import { CertificateChallengeOperationsService } from "../../src/services/certificate-challenge-operations.ts";
import { CertificateIssuanceOperationsService } from "../../src/services/certificate-issuance-operations.ts";
import { CertificateIssuerError } from "../../src/adapters/certificate-issuer.ts";
import {
  certificateIssuerDNSVisibilitySchema,
  certificateChallengeReceiptSchema,
  certificateAuthorizationReceiptSchema,
  certificateIssuanceReceiptSchema,
} from "@palsproxy/contracts";
import { CertificateTXTOperationsService } from "../../src/services/certificate-txt-operations.ts";
import { CertificateDNSPreparationsService } from "../../src/services/certificate-dns-preparations.ts";
import { certificateIssuerDNSReceiptSchema } from "@palsproxy/contracts";
import { DNSProviderError } from "../../src/adapters/cloudflare-dns.ts";
import { certificateOrderClaimSchema } from "@palsproxy/contracts";
import { CertificateOrderExecutionService } from "../../src/services/certificate-order-execution.ts";
import { SiteCertificateDispatchRepository } from "../../src/repositories/site-certificate-dispatch.ts";
import { PgCertificateTasks } from "../../src/repositories/postgres/certificate-tasks.ts";
import { AgentCertificateTasksService } from "../../src/services/agent-certificate-tasks.ts";
import { CertificateTasksService } from "../../src/services/certificate-tasks.ts";
import { siteDNSConfig } from "../../src/domain/site-dns.ts";
import { csr } from "./certificate-task.ts";
import { SiteDNSRepository } from "../../src/repositories/site-dns.ts";
import { PgSiteDNS } from "../../src/repositories/postgres/site-dns.ts";
import { NodeDNSService } from "../../src/services/node-dns.ts";
import { NodeDNSExpectationsService } from "../../src/services/node-dns-expectations.ts";
import { AgentConfigService } from "../../src/services/agent-configs.ts";
import { NodeConfigService } from "../../src/services/node-configs.ts";
import { AgentExchangeService } from "../../src/services/agent-exchange.ts";
import { heartbeatStore } from "../../src/repositories/heartbeat-store.ts";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { identityDatabase } from "./identity-database.ts";
import { AuthService } from "../../src/services/auth.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
import { machineEnrollmentStore } from "../../src/repositories/machine-enrollment-store.ts";
import { MachineService } from "../../src/services/machines.ts";
import type { Principal } from "../../src/services/principal.ts";
import { MachineEnrollmentService } from "../../src/services/machine-enrollment.ts";
export async function machineEnrollmentContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const { env } = await identityDatabase(t, provider);
  env.POSTGRES_FEATURE_SET = "identity-preview";
  await initialize(
    instanceStore(env),
    {
      siteName: "Enrollment",
      ownerName: "Owner",
      ownerEmail: "owner@example.invalid",
    },
    "machine-enrollment-contract",
  );
  const auth = await AuthService.create(env);
  const token = await auth.bootstrap(
    "owner@example.invalid",
    "enrollment-long-password",
    env.SETUP_SECRET!,
  );
  const owner = (await auth.session(token))!;
  const run = async (sql: string, args: (string | number | null)[] = []) => {
    if (provider === "d1")
      await env
        .DB!.prepare(sql.replace(/\$\d+/g, "?"))
        .bind(...args)
        .run();
    else await env.PG!.transaction((tx) => tx.query(sql, args));
  };
  const rows = async (sql: string, args: (string | number | null)[] = []) =>
    provider === "d1"
      ? (
          await env
            .DB!.prepare(sql.replace(/\$\d+/g, "?"))
            .bind(...args)
            .all()
        ).results
      : env.PG!.read(async (tx) => (await tx.query(sql, args)).rows);
  const now = Math.floor(Date.now() / 1000),
    repo = machineEnrollmentStore(env),
    service = new MachineEnrollmentService(env);
  env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  const principal: Principal = {
    id: owner.id,
    role: owner.role,
    kind: "session",
    hash: await digest(token),
    created_at: owner.created_at,
  };
  const machines = new MachineService(env, principal);
  const created = await machines.create(
    { name: "Managed lifecycle" },
    "machine-create-contract",
  );
  assert.deepEqual(
    await machines.create(
      { name: "Managed lifecycle" },
      "machine-create-contract",
    ),
    created,
  );
  await assert.rejects(
    () => machines.create({ name: "Different" }, "machine-create-contract"),
    { code: "idempotency_conflict" },
  );
  await machines.rename(created.id, 1, { name: "Renamed" });
  await assert.rejects(
    () => machines.rename(created.id, 1, { name: "Stale" }),
    { code: "revision_conflict" },
  );
  await machines.setRecord(created.id, 2, {
    monthly_cost: null,
    currency: "CNY",
    monthly_traffic_gb: null,
    notes: "contract",
  });
  const issued = await machines.issueEnrollment(
    created.id,
    3,
    "machine-enrollment-issue",
  );
  assert.deepEqual(
    await machines.issueEnrollment(created.id, 3, "machine-enrollment-issue"),
    issued,
  );
  const lifecycleToken = "pm_" + (await digest("managed-lifecycle"));
  const enrolled = await service.enroll("Bearer " + issued.token, {
    machine_token: lifecycleToken,
  });
  assert.equal(enrolled.machine_id, created.id);
  assert.equal((await machines.get(created.id)).enrollment_state, "paired");
  assert.equal((await machines.list()).items[0]?.id, created.id);
  await assert.rejects(
    () => machines.issueEnrollment(created.id, 3, "machine-enrollment-issue"),
    { code: "idempotency_unavailable" },
  );
  const heartbeat = heartbeatStore(env),
    credentialHash = await digest(lifecycleToken);
  const report = {
    boot_id: crypto.randomUUID(),
    sequence: 1,
    sampled_at: new Date().toISOString(),
    agent_version: "contract",
    auto_update: true,
    last_update: { code: "update_installed" as const, version: "0.1.0-rc.1", at: 1793404800 },
    logs: [{ at: 1793404800, code: "managed_started" as const }],
    applied_revision: 0,
    core_state: "unknown" as const,
  };
  const baseTime = Date.now() - 5000,
    stamp = new Date(baseTime).toISOString();
  assert.deepEqual(await heartbeat.receive(credentialHash, report, stamp), {
    accepted: true,
  });
  assert.deepEqual((await machines.get(created.id)).heartbeat?.logs, report.logs);
  assert.deepEqual((await machines.get(created.id)).heartbeat?.last_update, report.last_update);
  const listed = (await machines.list()).items[0].heartbeat!;
  assert.equal("logs" in listed, false);
  assert.equal("last_update" in listed, false);
  assert.deepEqual(await heartbeat.receive(credentialHash, report, stamp), {
    accepted: false,
  });
  const reboot = { ...report, boot_id: crypto.randomUUID() };
  assert.deepEqual(
    await heartbeat.receive(
      credentialHash,
      reboot,
      new Date(baseTime + 1000).toISOString(),
    ),
    { accepted: true },
  );
  assert.deepEqual(
    await heartbeat.receive(
      credentialHash,
      { ...report, sequence: 2 },
      new Date(baseTime + 2000).toISOString(),
    ),
    { accepted: false },
  );
  assert.deepEqual(
    await heartbeat.receive(credentialHash, { ...reboot, sequence: 2 }, stamp),
    { accepted: false },
  );
  const exchange = new AgentExchangeService(env),
    sampled_at = new Date().toISOString();
  const telemetry = {
    heartbeat: { ...reboot, sequence: 3, sampled_at, core_state: "running" },
    presence: {
      boot_id: reboot.boot_id,
      sequence: 3,
      applied_revision: 0,
      sampled_at,
      coverage: "core_excludes_loopback",
      nodes: [],
    },
  };
  const control = await exchange.receive("Bearer " + lifecycleToken, telemetry);
  assert.equal(control.accepted, true);
  assert.equal(control.presence_status, "accepted");
  assert.deepEqual(control.configuration, {
    machine_id: created.id,
    revision: 0,
    nodes: [],
  });
  assert.deepEqual(control.tasks, {
    certificate_requests: false,
    issued_certificates: false,
  });
  const nodes = new NodeConfigService(env, principal);
  const nodeInput = {
    name: "Trojan lifecycle",
    settings: {
      protocol: "trojan",
      listen: "127.0.0.1",
      port: 8443,
      server: "node.example.invalid",
      server_port: 443,
      server_name: "node.example.invalid",
      certificate_ref: "main",
    },
  };
  const node = await nodes.provisionIdempotent(
    created.id,
    5,
    nodeInput,
    "node-lifecycle-create",
  );
  assert.deepEqual(
    await nodes.provisionIdempotent(
      created.id,
      5,
      nodeInput,
      "node-lifecycle-create",
    ),
    node,
  );
  assert.equal((await nodes.list(created.id)).items[0]?.node_id, node.node_id);
  await assert.rejects(
    () =>
      nodes.provisionIdempotent(
        created.id,
        6,
        { ...nodeInput, name: "Port conflict" },
        "node-port-conflict-contract",
      ),
    { code: "revision_conflict" },
  );
  const updated = await nodes.updateFromSharing(created.id, node.node_id, 6, {
    ...nodeInput,
    name: "Updated Trojan",
    settings: { ...nodeInput.settings, server_port: 444 },
    node_revision: 1,
  });
  assert.equal(updated.revision, 2);
  assert.equal(
    (await nodes.get(created.id, node.node_id)).node.name,
    "Updated Trojan",
  );
  await assert.rejects(
    () =>
      nodes.provisionIdempotent(
        created.id,
        5,
        nodeInput,
        "node-lifecycle-create",
      ),
    { code: "idempotency_unavailable" },
  );
  const configuration = await new AgentConfigService(env).readForExchange(
    "Bearer " + lifecycleToken,
  );
  assert.equal(configuration.nodes[0]?.node_id, node.node_id);
  assert.equal(configuration.nodes[0]?.settings.protocol, "trojan");
  assert.deepEqual(configuration.nodes[0]?.access_owners?.[owner.id], []);
  const dns = new NodeDNSService(env, principal, { resolve: async () => [] });
  assert.equal((await dns.check(created.id, node.node_id)).node_revision, 2);
  assert.equal(
    (await dns.observation(created.id, node.node_id)).observation
      ?.node_revision,
    2,
  );
  const expectations = new NodeDNSExpectationsService(env, principal);
  const expected = { node_revision: 2, ipv4: ["203.0.113.10"], ipv6: [] };
  await expectations.save(
    created.id,
    node.node_id,
    1,
    expected,
    "node-dns-expectation-contract",
  );
  assert.deepEqual(
    await expectations.save(
      created.id,
      node.node_id,
      1,
      expected,
      "node-dns-expectation-contract",
    ),
    { ok: true },
  );
  assert.deepEqual(
    (await expectations.read(created.id, node.node_id)).ipv4,
    expected.ipv4,
  );
  await assert.rejects(
    () =>
      expectations.save(
        created.id,
        node.node_id,
        1,
        expected,
        "node-dns-stale-contract",
      ),
    { code: "revision_conflict" },
  );
  const impact = await nodes.archiveImpact(created.id, node.node_id);
  assert.equal(impact.can_archive, true);
  await assert.rejects(
    () => nodes.archive(created.id, node.node_id, 6, { node_revision: 2 }),
    { code: "revision_conflict" },
  );
  await nodes.archive(created.id, node.node_id, 7, { node_revision: 2 });
  assert.equal((await nodes.list(created.id)).items.length, 0);
  assert.equal(
    (await nodes.list(created.id, { status: "archived" })).items[0]?.node_id,
    node.node_id,
  );
  assert.equal(
    (
      await rows("SELECT * FROM source_managed_nodes WHERE node_id=$1", [
        node.node_id,
      ])
    ).length,
    0,
  );
  assert.equal(
    (
      await rows("SELECT * FROM node_listeners WHERE node_id=$1", [
        node.node_id,
      ])
    ).length,
    0,
  );
  Object.assign(env, {
    SITE_DNS_ENABLED: "true",
    SITE_DNS_INSTANCE_ID: crypto.randomUUID(),
    SITE_DNS_ZONE_ID: "a".repeat(32),
    SITE_DNS_ZONE_NAME: "example.invalid",
    SITE_DNS_TEMPLATE: "*.n.example.invalid",
    SITE_DNS_TOKEN: "synthetic-no-network-token",
  });
  const automatic = await nodes.provisionIdempotent(
    created.id,
    8,
    { ...nodeInput, settings: { ...nodeInput.settings, server: "1.1.1.1" } },
    "node-automatic-dns-contract",
  );
  assert.match(
    automatic.settings.server,
    /^[a-f0-9]{20}\.n\.example\.invalid$/,
  );
  const siteDNS =
    provider === "d1" ? new SiteDNSRepository(env.DB) : new PgSiteDNS(env);
  const pending = await siteDNS.pending(
    env.SITE_DNS_INSTANCE_ID!,
    env.SITE_DNS_ZONE_ID!,
    10,
  );
  const task = pending.find((row) => row.node_id === automatic.node_id)!;
  assert(task);
  assert.deepEqual(task.ipv4, ["1.1.1.1"]);
  await siteDNS.attempted(task);
  assert.equal(await siteDNS.claim(task, [], "synthetic-fingerprint"), true);
  assert.equal(await siteDNS.claim(task, [], "synthetic-fingerprint"), false);
  task.revision++;
  assert.equal(await siteDNS.authorized(task), true);
  await assert.rejects(
    () => nodes.archive(created.id, automatic.node_id, 9, { node_revision: 1 }),
    { code: "node_dns_pending" },
  );
  await siteDNS.finish(task, "configured", []);
  assert.equal(
    (await nodes.get(created.id, automatic.node_id)).node.site_dns?.state,
    "configured",
  );
  const dispatcher =
    provider === "d1"
      ? new SiteCertificateDispatchRepository(env.DB)
      : new PgCertificateTasks(env);
  const binding = {
    issuer_origin: "https://issuer.example.invalid",
    issuer_id: crypto.randomUUID(),
    account_url: "https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",
    account_key_sha256: "e".repeat(64),
  };
  await dispatcher.dispatch(siteDNSConfig(env)!, binding, 10);
  await dispatcher.dispatch(siteDNSConfig(env)!, binding, 10);
  const agentCertificates = new AgentCertificateTasksService(env),
    certificates = new CertificateTasksService(env);
  const certificatePending = await agentCertificates.pending(
    "Bearer " + lifecycleToken,
  );
  assert.equal(certificatePending.items.length, 1);
  const certificateTask = certificatePending.items[0]!;
  assert.equal(certificateTask.node_id, automatic.node_id);
  assert.equal(
    (
      await rows("SELECT * FROM certificate_workflows WHERE request_id=$1", [
        certificateTask.request_id,
      ])
    ).length,
    1,
  );
  const signedCSR = await csr(certificateTask);
  const csrResult = await agentCertificates.submit(
    "Bearer " + lifecycleToken,
    signedCSR,
  );
  assert.equal(csrResult.state, "csr_ready");
  assert.deepEqual(
    await agentCertificates.submit("Bearer " + lifecycleToken, signedCSR),
    csrResult,
  );
  await assert.rejects(
    () =>
      agentCertificates.submit("Bearer " + lifecycleToken, {
        ...signedCSR,
        server_name: "different.example.invalid",
      }),
    { code: "invalid_input" },
  );
  const replacementCSR = await csr(certificateTask);
  await assert.rejects(
    () => agentCertificates.submit("Bearer " + lifecycleToken, replacementCSR),
    { code: "revision_conflict" },
  );
  assert.equal(
    (await certificates.latest(principal, created.id, automatic.node_id)).task
      ?.revision,
    2,
  );
  assert.deepEqual(await agentCertificates.issued("Bearer " + lifecycleToken), {
    machine_id: created.id,
    items: [],
  });
  await assert.rejects(
    () =>
      agentCertificates.received(
        "Bearer " + lifecycleToken,
        certificateTask.request_id,
        {
          request_id: certificateTask.request_id,
          csr_sha256: signedCSR.csr_sha256,
          fingerprint_sha256: "b".repeat(64),
        },
      ),
    { code: "revision_conflict" },
  );
  await assert.rejects(() =>
    run("UPDATE certificate_tasks SET server_name=$1 WHERE id=$2", [
      "changed.example.invalid",
      certificateTask.request_id,
    ]),
  );
  const workflows = certificateWorkflowStore(env);
  await workflows.request(
    principal,
    created.id,
    automatic.node_id,
    certificateTask.request_id,
    1,
  );
  const cleanupAuthority = await workflows.claimCleanup(
    certificateTask.request_id,
    binding,
  );
  assert.ok(cleanupAuthority?.cleanup_only);
  assert.equal(
    await workflows.claimCleanup(certificateTask.request_id, binding),
    null,
  );
  assert.equal((await workflows.facts(cleanupAuthority)).order_state, null);
  await assert.rejects(() => workflows.advance(cleanupAuthority, "issuance"), {
    code: "forbidden",
  });
  await workflows.finish(cleanupAuthority);
  await assert.rejects(() => workflows.release(cleanupAuthority, 30));

  await certificates.repo.cancel(
    principal,
    created.id,
    automatic.node_id,
    certificateTask.request_id,
    2,
  );
  assert.equal(
    (
      await rows(
        "SELECT state FROM certificate_workflows WHERE request_id=$1",
        [certificateTask.request_id],
      )
    )[0]?.state,
    "cancelled",
  );
  const manualInput = {
    request_id: crypto.randomUUID(),
    node_revision: 1,
    connection_id: task.binding_id,
    connection_revision: 1,
    environment: "staging",
  };
  const manualIntent = await certificates.prepareIntent(
    principal,
    created.id,
    automatic.node_id,
    manualInput,
  );
  const manual = await workflows.start(principal, manualIntent, binding, true, true);
  assert.deepEqual(
    await workflows.start(principal, manualIntent, binding, true, true),
    manual,
  );
  await assert.rejects(
    () => workflows.start(principal, manualIntent, binding, false),
    { code: "revision_conflict" },
  );
  assert.equal(
    (
      await workflows.publicStatus(
        principal,
        created.id,
        automatic.node_id,
        manual.request_id,
      )
    ).workflow?.deploy,
    true,
  );

  assert.deepEqual(
    await certificates.create(
      principal,
      created.id,
      automatic.node_id,
      manualInput,
    ),
    manual,
  );
  assert.equal(
    (await agentCertificates.pending("Bearer " + lifecycleToken)).items[0]
      ?.request_id,
    manual.request_id,
  );
  const advanceWorkflow = async (next: string) => {
    const authority = await workflows.claim(manual.request_id, binding);
    assert.ok(authority);
    assert.equal(await workflows.claim(manual.request_id, binding), null);

    assert.equal(
      (await workflows.inspect(authority)).node_id,
      automatic.node_id,
    );
    await workflows.advance(authority, next);
    await assert.rejects(() => workflows.release(authority, 30));
  };
  const stalled = await workflows.claim(manual.request_id, binding);
  assert.ok(stalled);
  await assert.rejects(() => workflows.advance(stalled, "order"));
  await workflows.attention(stalled, "execution_unavailable");
  const attention = (
    await workflows.publicStatus(
      principal,
      created.id,
      automatic.node_id,
      manual.request_id,
    )
  ).workflow!;
  assert.equal(attention.state, "attention");
  await workflows.resume(
    principal,
    created.id,
    automatic.node_id,
    manual.request_id,
    attention.revision,
    binding,
  );
  await assert.rejects(() => workflows.inspect(stalled));
  await agentCertificates.submit("Bearer " + lifecycleToken, await csr(manual));
  await advanceWorkflow("order");
  const nativeOrders = new NativeAcmeOrdersRepository(env.DB!, env);
  const nativeActions = new NativeAcmeActionsRepository(env.DB!, env);
  const nativeAdmissions = new NativeCertificateAdmissionsRepository(
    env.DB!,
    "synthetic-trust-contract",
    env,
  );
  const issuerCalls: string[] = [];
  const orderURL = "https://acme-staging-v02.api.letsencrypt.org/acme/order/1";
  const orders = new CertificateOrderExecutionService(env, {
    binding: () => binding,
    request: async (operation, raw) => {
      const input = certificateOrderClaimSchema.parse(raw);
      issuerCalls.push(operation);
      if (operation === "create") {
        assert.equal((await nativeOrders.claim(input)).owned, true);
        assert.equal((await nativeOrders.claim(input)).owned, false);
        await assert.rejects(() =>
          nativeOrders.read({ ...input, claim_id: crypto.randomUUID() }),
        );
      } else {
        await nativeOrders.record(input, orderURL);
        await nativeOrders.record(input, orderURL);
      }
      return {
        ...binding,
        claim_id: input.claim_id,
        request_id: input.request_id,
        csr_sha256: input.csr_sha256,
        ...(operation === "create"
          ? { state: "submitted" as const }
          : { state: "order_known" as const, order_url: orderURL }),
      };
    },
  });
  assert.equal(
    (
      await orders.execute(
        principal,
        created.id,
        automatic.node_id,
        manual.request_id,
        "start",
      )
    ).state,
    "submitted",
  );
  assert.equal(
    (
      await orders.execute(
        principal,
        created.id,
        automatic.node_id,
        manual.request_id,
        "start",
      )
    ).state,
    "order_known",
  );
  assert.deepEqual(issuerCalls, ["create", "lookup"]);
  await advanceWorkflow("dns");
  await assert.rejects(() => orders.repo.claim(principal, manual.request_id), {
    code: "revision_conflict",
  });
  await assert.rejects(
    () =>
      orders.repo.prepare(principal, manual.request_id, {
        ...binding,
        account_key_sha256: "f".repeat(64),
      }),
    { code: "revision_conflict" },
  );
  const originalClaim = await orders.repo.originalClaim(
    principal,
    manual.request_id,
    true,
  );
  await assert.rejects(
    () =>
      orders.repo.recordCreated(
        manual.request_id,
        crypto.randomUUID(),
        orderURL,
      ),
    { code: "revision_conflict" },
  );
  await assert.rejects(
    () =>
      certificates.repo.cancel(
        principal,
        created.id,
        automatic.node_id,
        manual.request_id,
        2,
      ),
    { code: "revision_conflict" },
  );
  const dnsReceipt = certificateIssuerDNSReceiptSchema.parse({
    ...binding,
    claim_id: originalClaim.claim_id,
    request_id: manual.request_id,
    csr_sha256: originalClaim.csr_sha256,
    state: "order_known",
    order_url: orderURL,
    proof: {
      request_id: manual.request_id,
      machine_id: created.id,
      node_id: automatic.node_id,
      node_revision: 1,
      server_name: manual.server_name,
      order_url: orderURL,
      authorization_url:
        "https://acme-staging-v02.api.letsencrypt.org/acme/authz/1",
      authorization_state: "pending",
      challenge_url:
        "https://acme-staging-v02.api.letsencrypt.org/acme/chall/1",
      challenge_state: "pending",
      name: "_acme-challenge." + manual.server_name,
      value: "a".repeat(43),
    },
  });
  const dnsIssuer = { binding: () => binding, dns: async () => dnsReceipt };
  const preparation = new CertificateDNSPreparationsService(env, dnsIssuer);
  await assert.rejects(
    () =>
      preparation.repo.prepare(principal, manual.request_id, {
        ...dnsReceipt,
        account_key_sha256: "0".repeat(64),
      }),
    { code: "revision_conflict" },
  );
  const txtRecord = {
    id: "b".repeat(32),
    name: dnsReceipt.proof.name!,
    type: "TXT" as const,
    content: dnsReceipt.proof.value!,
    ttl: 60,
    proxied: false,
    version: "v1",
  };
  let present = false,
    creates = 0,
    deletes = 0;
  const txt = new CertificateTXTOperationsService(env, dnsIssuer, (grant) => {
    assert.equal(grant.token, env.SITE_DNS_TOKEN);
    assert.deepEqual(grant.names, [manual.server_name]);
    return {
      certificateTXTSnapshot: async () => ({
        name: txtRecord.name,
        records: present ? [txtRecord] : [],
        marked: new Set(present ? [txtRecord.id] : []),
      }),
      recoverCertificateTXT: async () =>
        present
          ? { state: "found" as const, record: txtRecord }
          : { state: "missing" as const },
      createCertificateTXT: async (_name, _value, _id, guard) => {
        await guard?.();
        creates++;
        present = true;
        throw new DNSProviderError("outcome_unknown");
      },
      deleteCertificateTXT: async (_name, _value, _id, before, guard) => {
        await guard?.();
        assert.deepEqual(before, txtRecord);
        deletes++;
        present = false;
        throw new DNSProviderError("outcome_unknown");
      },
    };
  });
  assert.equal(
    (
      await txt.execute(
        principal,
        created.id,
        automatic.node_id,
        manual.request_id,
      )
    ).state,
    "present",
  );
  assert.equal(
    (
      await txt.execute(
        principal,
        created.id,
        automatic.node_id,
        manual.request_id,
      )
    ).state,
    "present",
  );
  assert.equal(creates, 1);
  await advanceWorkflow("challenge");
  const {
    challenge_url: _challengeURL,
    challenge_state: _challengeState,
    name: _txtName,
    value: _txtValue,
    ...validProof
  } = dnsReceipt.proof;
  const { proof: _proof, ...orderReceipt } = dnsReceipt;
  const challengeCalls: string[] = [];
  const challenges = new CertificateChallengeOperationsService(env, {
    binding: () => binding,
    visibility: async () =>
      certificateIssuerDNSVisibilitySchema.parse({
        ...dnsReceipt,
        visibility: {
          state: "visible",
          ttl: 60,
          observed_at: Math.floor(Date.now() / 1000),
          dnssec_verified: false,
        },
      }),
    challenge: async (operation, raw) => {
      challengeCalls.push(operation);
      if (operation === "accept") {
        const initial = certificateChallengeReceiptSchema.parse({
          ...dnsReceipt,
          acceptance_state: "submitted",
        });
        assert.equal(
          (await nativeActions.claim("challenge", raw, initial)).owned,
          true,
        );
        assert.equal(
          (await nativeActions.claim("challenge", raw, initial)).owned,
          false,
        );
        await nativeActions.record("challenge", raw, {
          ...initial,
          acceptance_state: "processing",
        });
      }
      assert.ok(await nativeActions.read("challenge", raw));
      return certificateChallengeReceiptSchema.parse({
        ...dnsReceipt,
        acceptance_state: "processing",
      });
    },
    authorization: async () =>
      certificateAuthorizationReceiptSchema.parse({
        ...orderReceipt,
        authorization: {
          ...validProof,
          authorization_state: "valid",
          order_state: "ready",
          observed_at: Math.floor(Date.now() / 1000),
          state: "valid",
        },
      }),
  });
  const certificateArgs = [
    principal,
    created.id,
    automatic.node_id,
    manual.request_id,
  ] as const;
  assert.equal((await challenges.start(...certificateArgs)).state, "accepted");
  await assert.rejects(() => txt.cleanup(...certificateArgs), {
    code: "revision_conflict",
  });
  assert.equal(
    (await challenges.recover(...certificateArgs)).state,
    "authorization_valid",
  );
  assert.equal(
    (await challenges.start(...certificateArgs)).state,
    "authorization_valid",
  );
  assert.deepEqual(challengeCalls, ["accept", "lookup"]);
  await advanceWorkflow("cleanup");
  await assert.rejects(
    () =>
      challenges.repo.recordValid(manual.request_id, {
        ...orderReceipt,
        csr_sha256: "0".repeat(64),
        proof: { ...validProof, authorization_state: "valid" },
      }),
    { code: "revision_conflict" },
  );
  const issueReceipt = certificateIssuanceReceiptSchema.parse({
    ...orderReceipt,
    issuance_state: "issued",
    certificate: {
      request_id: manual.request_id,
      machine_id: created.id,
      node_id: automatic.node_id,
      node_revision: 1,
      server_name: manual.server_name,
      csr_sha256: originalClaim.csr_sha256,
      order_url: orderURL,
      certificate_url:
        "https://acme-staging-v02.api.letsencrypt.org/acme/cert/1",
      chain_pem:
        "-----BEGIN CERTIFICATE-----\nYWJj\n-----END CERTIFICATE-----\n",
      fingerprint_sha256: "b".repeat(64),
      not_before: new Date(Date.now() - 60000).toISOString(),
      not_after: new Date(Date.now() + 86400000).toISOString(),
    },
  });
  const issueCalls: string[] = [];
  const issuance = new CertificateIssuanceOperationsService(env, {
    binding: () => binding,
    issuance: async (operation) => {
      issueCalls.push(operation);
      if (operation === "issue") {
        const initial = certificateIssuanceReceiptSchema.parse({
          ...orderReceipt,
          issuance_state: "submitted",
        });
        assert.equal(
          (await nativeActions.claim("issuance", originalClaim, initial)).owned,
          true,
        );
        assert.equal(
          (await nativeActions.claim("issuance", originalClaim, initial)).owned,
          false,
        );
        throw new CertificateIssuerError();
      }
      await assert.rejects(() =>
        nativeActions.record("issuance", originalClaim, issueReceipt),
      );
      const admission = await nativeAdmissions.retain(
        originalClaim,
        issueReceipt.certificate!,
      );
      assert.equal(admission.state, "identity_checked");
      await assert.rejects(() =>
        new NativeCertificateAdmissionsRepository(
          env.DB!,
          "changed-trust",
          env,
        ).read(originalClaim),
      );
      const next = await nativeAdmissions.nextAnchor(originalClaim, 0);
      assert.equal(next.anchorIndex, 1);
      assert.equal(
        (await nativeAdmissions.nextAnchor(originalClaim, 0)).anchorIndex,
        1,
      );
      const validUntil = Date.now() + 60000;
      await nativeAdmissions.verify(originalClaim, validUntil, 1);
      await nativeAdmissions.verify(originalClaim, validUntil, 1);
      await nativeActions.record("issuance", originalClaim, issueReceipt);
      await nativeActions.record("issuance", originalClaim, issueReceipt);
      return issueReceipt;
    },
  });
  assert.equal(
    (await issuance.execute(...certificateArgs, "start")).state,
    "submitted",
  );
  assert.equal(
    (await issuance.execute(...certificateArgs, "start")).state,
    "issued",
  );
  assert.equal(
    (await issuance.execute(...certificateArgs, "start")).state,
    "issued",
  );
  assert.deepEqual(issueCalls, ["issue", "issue-recover"]);
  await assert.rejects(
    () => issuance.repo.claim(principal, manual.request_id),
    { code: "revision_conflict" },
  );
  await issuance.repo.recordIssued(manual.request_id, issueReceipt);
  await assert.rejects(() =>
    issuance.repo.recordIssued(manual.request_id, {
      ...issueReceipt,
      certificate: {
        ...issueReceipt.certificate!,
        fingerprint_sha256: "c".repeat(64),
      },
    }),
  );
  const issuedList = await agentCertificates.issued("Bearer " + lifecycleToken);
  assert("items" in issuedList);
  assert.equal(issuedList.items[0]?.request_id, manual.request_id);
  const issuedMaterial = await agentCertificates.issued(
    "Bearer " + lifecycleToken,
    manual.request_id,
  );
  assert("chain_pem" in issuedMaterial);
  assert.equal(issuedMaterial.fingerprint_sha256, "b".repeat(64));
  assert.equal("order_url" in issuedMaterial, false);
  const received = {
    request_id: manual.request_id,
    csr_sha256: originalClaim.csr_sha256,
    fingerprint_sha256: "b".repeat(64),
  };
  assert.equal(
    (
      await agentCertificates.received(
        "Bearer " + lifecycleToken,
        manual.request_id,
        received,
      )
    ).state,
    "received",
  );
  await agentCertificates.received(
    "Bearer " + lifecycleToken,
    manual.request_id,
    received,
  );
  await assert.rejects(
    () =>
      agentCertificates.received(
        "Bearer " + lifecycleToken,
        manual.request_id,
        { ...received, fingerprint_sha256: "c".repeat(64) },
      ),
    { code: "revision_conflict" },
  );

  await assert.rejects(() => txt.repo.claim(principal, manual.request_id), {
    code: "revision_conflict",
  });
  assert.equal(
    (
      await txt.cleanup(
        principal,
        created.id,
        automatic.node_id,
        manual.request_id,
      )
    ).state,
    "cleaned",
  );
  assert.equal(
    (
      await txt.cleanup(
        principal,
        created.id,
        automatic.node_id,
        manual.request_id,
      )
    ).state,
    "cleaned",
  );
  assert.equal(deletes, 1);
  await advanceWorkflow("issuance");
  await advanceWorkflow("delivery");
  await assert.rejects(() =>
    run(
      "UPDATE certificate_txt_operations SET state='prepared' WHERE request_id=$1",
      [manual.request_id],
    ),
  );
  const deployments = new CertificateDeploymentsService(env);
  await assert.rejects(
    () =>
      deployments.select(
        principal,
        created.id,
        automatic.node_id,
        manual.request_id,
        8,
      ),
    { code: "revision_conflict" },
  );
  const selected = await deployments.select(
    principal,
    created.id,
    automatic.node_id,
    manual.request_id,
    9,
  );
  assert.equal(selected.deployment?.selected, true);
  assert.equal(selected.deployment?.desired_revision, 5);
  const selectedReplay = await deployments.select(
    principal,
    created.id,
    automatic.node_id,
    manual.request_id,
    9,
  );
  assert.deepEqual(selectedReplay.deployment, selected.deployment);
  await advanceWorkflow("loading");
  const deployedConfig = await new AgentConfigService(env).readForExchange(
    "Bearer " + lifecycleToken,
  );
  assert.equal(deployedConfig.revision, 5);
  assert.deepEqual(
    deployedConfig.nodes.find((n) => n.node_id === automatic.node_id)
      ?.issued_certificate,
    received,
  );
  assert.notEqual(selected.loading.state, "loaded");
  const loadedAt = new Date().toISOString();
  const loaded = await exchange.receive("Bearer " + lifecycleToken, {
    heartbeat: {
      ...reboot,
      sequence: 4,
      sampled_at: loadedAt,
      applied_revision: 5,
      core_state: "running",
    },
    presence: {
      boot_id: reboot.boot_id,
      sequence: 4,
      sampled_at: loadedAt,
      applied_revision: 5,
      coverage: "core_excludes_loopback",
      nodes: [
        {
          node_id: automatic.node_id,
          revision: 1,
          members: Object.keys(deployedConfig.nodes.find((n) => n.node_id === automatic.node_id)!.access_owners!).map(member_id => ({ member_id, active_ips: 0 })),
          certificate: {
            fingerprint_sha256: received.fingerprint_sha256,
            issued_request: {
              request_id: received.request_id,
              csr_sha256: received.csr_sha256,
            },
            server_name: issuedMaterial.server_name,
            not_before: issuedMaterial.not_before,
            not_after: issuedMaterial.not_after,
            trust_store: "local",
            reload_state: "loaded",
          },
        },
      ],
    },
  });
  assert.equal(loaded.accepted, true);
  assert.equal(loaded.presence_status, "accepted");
  const presence = new MachinePresenceService(env, principal);
  const online = await presence.list(created.id, "", automatic.node_id);
  assert.equal(online.state, "current");
  assert.equal(
    online.items.length,
    Object.keys(deployedConfig.nodes.find((n) => n.node_id === automatic.node_id)!.access_owners!)
      .length,
  );
  assert.ok(
    online.items.every(
      (row) => row.node_id === automatic.node_id && row.active_ips === 0,
    ),
  );
  const stale = await presence.repo.list(
    principal,
    created.id,
    "",
    Date.parse(loadedAt) + 91_000,
  );
  assert.notEqual(stale.state, "current");
  assert.deepEqual(stale.items, []);

  assert.equal(
    (
      await deployments.repo.read(
        principal,
        created.id,
        automatic.node_id,
        manual.request_id,
      )
    ).loading.state,
    "loaded",
  );
  const usageService = new AgentUsageService(env);
  const usage = new MachineUsageService(env, principal);
  const usageBatch = {
    batch_id: "usage-first",
    node_id: automatic.node_id,
    epoch: "boot-usage",
    revision: 1,
    sampled_at: loadedAt,
    members: Object.keys(deployedConfig.nodes.find((n) => n.node_id === automatic.node_id)!.access_owners!).map(member_id => ({
        member_id,
        upload_bytes: "9007199254740993",
        download_bytes: "11",
      })),
  };
  const usageReplies = await Promise.all([
    usageService.receive("Bearer " + lifecycleToken, usageBatch),
    usageService.receive("Bearer " + lifecycleToken, usageBatch),
  ]);
  assert.equal(usageReplies.filter((r) => !r.replayed).length, 1);
  const counters = await usage.list(created.id, "", automatic.node_id);
  assert.equal(counters.items.length, usageBatch.members.length);
  assert.ok(
    counters.items.every(
      (row) =>
        row.upload_bytes === "9007199254740993" && row.download_bytes === "11",
    ),
  );
  const totals = await usage.summary(created.id);
  assert.equal(totals.day.batch_count, 1);
  assert.equal(
    totals.day.upload_bytes,
    (9007199254740993n * BigInt(usageBatch.members.length)).toString(),
  );
  await assert.rejects(
    () =>
      usageService.receive("Bearer " + lifecycleToken, {
        ...usageBatch,
        members: usageBatch.members.map((m) => ({
          ...m,
          download_bytes: "12",
        })),
      }),
    { code: "usage_batch_conflict" },
  );
  const nextUsage = {
    ...usageBatch,
    batch_id: "usage-second",
    sampled_at: new Date(Date.parse(loadedAt) + 1000).toISOString(),
    members: usageBatch.members.map((m) => ({
      ...m,
      upload_bytes: "9007199254741093",
      download_bytes: "31",
    })),
  };
  await usageService.receive("Bearer " + lifecycleToken, nextUsage);
  const traffic = new MachineTrafficService(env, principal);
  const historyQuery = {
    node_id: automatic.node_id,
    from: loadedAt,
    to: new Date(Date.parse(loadedAt) + 2000).toISOString(),
  };
  const series = await traffic.read(created.id, historyQuery);
  assert.equal(series.history_truncated, false);
  assert.ok(series.points.length > 0);
  const resources = await new ResourceHistoryService(env, principal).read(
    created.id,
    {
      from: new Date(Date.parse(loadedAt) - 60000).toISOString(),
      to: historyQuery.to,
    },
  );
  assert.ok(resources.points.some((point) => point.sequence === 4));
  const retention = new StorageRetentionService(env, principal);
  const fleet = await machines.fleet();
  assert.ok(fleet.servers.total >= 1);
  assert.ok(fleet.servers.connected >= 1);
  assert.ok(fleet.nodes.current >= 1);
  assert.equal(fleet.usage.month.batch_count, 2);
  assert.equal(
    fleet.usage.month.upload_bytes,
    (9007199254741093n * BigInt(usageBatch.members.length)).toString(),
  );
  assert.equal(
    (await new OperationsService(env, principal).list({})).components.agents,
    Number(
      (
        await rows(
          "SELECT count(*) AS n FROM machines WHERE enrollment_state='paired'",
        )
      )[0].n,
    ),
  );
  const initialPolicy = await retention.read();
  await retention.update(initialPolicy.policy.revision, {
    enabled: true,
    budget_bytes: 1000000,
    high_percent: 20,
    low_percent: 10,
    minimum_days: 8,
  });
  await assert.rejects(
    () =>
      retention.update(initialPolicy.policy.revision, {
        enabled: false,
        budget_bytes: 1000000,
        high_percent: 20,
        low_percent: 10,
        minimum_days: 8,
      }),
    { code: "revision_conflict" },
  );
  const cleanupAt = Date.now() + 45 * 86400000;
  const compacted = await retention.repo.run(cleanupAt, 1000000);
  assert.equal(compacted.compacted, 1);
  const retained = await usage.list(created.id, "", automatic.node_id);
  assert.ok(
    retained.items.every((row) => row.upload_bytes === "9007199254741093"),
  );
  const trimmed = await traffic.read(created.id, historyQuery);
  assert.equal(trimmed.history_truncated, true);
  assert.ok(trimmed.history_removed_through);
  assert.equal(
    (await usageService.receive("Bearer " + lifecycleToken, usageBatch))
      .replayed,
    true,
  );
  assert.equal((await retention.repo.run(cleanupAt, 1000000)).status, "busy");
  const historyStore =
    env.DATABASE_PROVIDER === "postgres"
      ? new PgMachineHistory(env)
      : new ResourceHistoryRepository(env.DB);
  assert.ok((await historyStore.prune(cleanupAt, 1)).deleted <= 1);
  await assert.rejects(() =>
    run("DELETE FROM node_usage_batches WHERE machine_id=$1 AND batch_id=$2", [
      created.id,
      nextUsage.batch_id,
    ]),
  );
  await assert.rejects(() =>
    run("DELETE FROM node_usage_receipts WHERE machine_id=$1 AND batch_id=$2", [
      created.id,
      usageBatch.batch_id,
    ]),
  );
  const observed = await new MachineCertificatesService(env, principal).list(
    created.id,
  );
  assert.equal(
    observed.items[0]?.certificate?.fingerprint_sha256,
    received.fingerprint_sha256,
  );
  assert.equal(observed.items[0]?.observation_state, "current");
  const renewals = new CertificateRenewalsService(env).repo;
  const renewalInput = {
    enabled: true,
    request_id: manual.request_id,
    revision: 0,
  };
  assert.equal(
    (await renewals.readPolicy(principal, created.id, automatic.node_id))
      .policy,
    null,
  );
  await assert.rejects(
    () =>
      renewals.configure(
        principal,
        created.id,
        automatic.node_id,
        renewalInput,
        binding,
      ),
    { code: "revision_conflict" },
  );
  const completion = await workflows.claim(manual.request_id, binding);
  assert.ok(completion);
  assert.equal(await workflows.complete(completion), true);
  assert.equal(
    (
      await workflows.publicStatus(
        principal,
        created.id,
        automatic.node_id,
        manual.request_id,
      )
    ).workflow?.state,
    "completed",
  );
  assert.equal(await workflows.claim(manual.request_id, binding), null);
  // A member-only publication carries the current selection, not the immutable issuance intent.
  const stores = agentConfigStores(env);
  const beforeMembers = await stores.repo.snapshot(credentialHash);
  const originalNode = (await new AgentConfigService(env).readForExchange("Bearer " + lifecycleToken)).nodes.find(n=>n.node_id===automatic.node_id)!;
  const selectedCertificate=originalNode.issued_certificate;
  const stored=beforeMembers.nodes.find(n=>n.node_id===automatic.node_id)!;
  const privateNode=JSON.parse(await unseal(env.DATA_ENCRYPTION_KEY,stored.config_ciphertext,`node:${stored.node_id}:${stored.revision}`));
  const memberRevision = originalNode.revision + 1;
  await stores.publication.apply(credentialHash, created.id, beforeMembers.revision, [{
    node_id: automatic.node_id, revision: originalNode.revision,
    ciphertext: await seal(env.DATA_ENCRYPTION_KEY, JSON.stringify({...privateNode,revision:memberRevision}), `node:${automatic.node_id}:${memberRevision}`),
    members: Object.keys(originalNode.access_owners!),
    desired_members: await stores.audience.desiredMembers(automatic.node_id),
  }]);
  const carried = await new AgentConfigService(env).readForExchange("Bearer " + lifecycleToken);
  assert.equal(carried.nodes.find(n=>n.node_id===automatic.node_id)?.revision, memberRevision);
  assert.deepEqual(carried.nodes.find(n=>n.node_id===automatic.node_id)?.issued_certificate, selectedCertificate);
  const selectionLoadedAt = new Date().toISOString();
  const selectionLoaded = await exchange.receive("Bearer " + lifecycleToken, {
    heartbeat: {
      ...reboot,
      sequence: 5,
      sampled_at: selectionLoadedAt,
      applied_revision: carried.revision,
      core_state: "running",
    },
    presence: {
      boot_id: reboot.boot_id,
      sequence: 5,
      sampled_at: selectionLoadedAt,
      applied_revision: carried.revision,
      coverage: "core_excludes_loopback",
      nodes: [
        {
          node_id: automatic.node_id,
          revision: memberRevision,
          members: Object.keys(carried.nodes.find((n) => n.node_id === automatic.node_id)!.access_owners!).map(member_id => ({ member_id, active_ips: 0 })),
          certificate: {
            fingerprint_sha256: received.fingerprint_sha256,
            issued_request: {
              request_id: received.request_id,
              csr_sha256: received.csr_sha256,
            },
            server_name: issuedMaterial.server_name,
            not_before: issuedMaterial.not_before,
            not_after: issuedMaterial.not_after,
            trust_store: "local",
            reload_state: "loaded",
          },
        },
      ],
    },
  });
  assert.equal(selectionLoaded.accepted, true);
  assert.equal(selectionLoaded.presence_status, "accepted");
  const carriedDeployment = await deployments.repo.read(principal,created.id,automatic.node_id,manual.request_id);
  assert.equal(carriedDeployment.deployment?.configuration_current,true);
  assert.equal(carriedDeployment.loading.state,"loaded");


  await assert.rejects(
    () =>
      renewals.configure(
        principal,
        created.id,
        automatic.node_id,
        { ...renewalInput, revision: 4 },
        binding,
      ),
    { code: "revision_conflict" },
  );
  const enabled = (
    await renewals.readPolicy(principal, created.id, automatic.node_id)
  ).policy!;
  assert.equal(enabled.state, "active");
  assert.equal(
    enabled.next_run_at,
    certificateRenewalAt(issuedMaterial.not_before, issuedMaterial.not_after),
  );
  await assert.rejects(
    () =>
      renewals.configure(
        principal,
        created.id,
        automatic.node_id,
        renewalInput,
        binding,
      ),
    { code: "revision_conflict" },
  );
  await run(
    "UPDATE certificate_renewal_policies SET next_run_at=0 WHERE node_id=$1",
    [automatic.node_id],
  );
  assert.equal(
    (await renewals.due()).some((p) => p.node_id === automatic.node_id),
    true,
  );
  const races = await Promise.allSettled([
    renewals.dispatch(automatic.node_id, enabled.revision, binding),
    renewals.dispatch(automatic.node_id, enabled.revision, binding),
  ]);
  assert.ok(races.some((r) => r.status === "fulfilled"));
  for (const outcome of races)
    if (outcome.status === "rejected") {
      assert.match(String(outcome.reason), /CHECK constraint failed: ok=1/);
    }
  const dispatched = (
    await renewals.readPolicy(principal, created.id, automatic.node_id)
  ).policy!;
  assert.ok(dispatched.active_request_id);
  assert.notEqual(dispatched.active_request_id, manual.request_id);
  assert.equal(
    (
      await certificates.repo.read(
        principal,
        created.id,
        automatic.node_id,
        dispatched.active_request_id,
      )
    ).authorization_current,
    true,
  );
  assert.equal(
    Number(
      (
        await rows(
          "SELECT count(*) AS n FROM certificate_tasks WHERE renewal_node_id=$1",
          [automatic.node_id],
        )
      )[0]?.n,
    ),
    1,
  );
  await renewals.configure(
    principal,
    created.id,
    automatic.node_id,
    { ...renewalInput, enabled: false, revision: dispatched.revision },
    binding,
  );
  assert.equal(
    (
      await certificates.repo.read(
        principal,
        created.id,
        automatic.node_id,
        dispatched.active_request_id,
      )
    ).authorization_current,
    false,
  );
  assert.equal(
    (
      await deployments.repo.read(
        principal,
        created.id,
        automatic.node_id,
        manual.request_id,
      )
    ).deployment?.selected,
    true,
  );
  await certificates.repo.cancel(
    principal,
    created.id,
    automatic.node_id,
    dispatched.active_request_id,
    1,
  );
  await renewals.configure(
    principal,
    created.id,
    automatic.node_id,
    { ...renewalInput, revision: 2 },
    binding,
  );
  await run(
    "UPDATE certificate_renewal_policies SET next_run_at=0 WHERE node_id=$1",
    [automatic.node_id],
  );
  await renewals.dispatch(automatic.node_id, 3, {
    ...binding,
    account_key_sha256: "f".repeat(64),
  });
  const blocked = (
    await renewals.readPolicy(principal, created.id, automatic.node_id)
  ).policy!;
  assert.equal(blocked.state, "attention");
  assert.equal(blocked.last_error, "authorization_changed");
  const beforeRename = await nodes.get(created.id, automatic.node_id);
  const rename = {
    node_revision: beforeRename.node.revision,
    settings: beforeRename.node.settings,
    name: "Renamed TLS listener",
  };
  const renamed = await nodes.updateFromSharing(
    created.id, automatic.node_id, beforeRename.machine_revision, rename,
  );
  const afterRename = await new AgentConfigService(env).readForExchange("Bearer " + lifecycleToken);
  assert.deepEqual(
    afterRename.nodes.find(n => n.node_id === automatic.node_id)?.issued_certificate,
    selectedCertificate,
    "renaming a listener preserves its selected certificate",
  );
  assert.equal(afterRename.revision, beforeRename.desired_revision);
  assert.equal(renamed.revision, beforeRename.node.revision);
  assert.equal(renamed.machine_revision, beforeRename.machine_revision + 1);
  assert.equal((await nodes.get(created.id, automatic.node_id)).node.name, rename.name);
  await assert.rejects(
    () => nodes.updateFromSharing(created.id, automatic.node_id, beforeRename.machine_revision, rename),
    { code: "revision_conflict" },
  );
  await nodes.updateFromSharing(created.id,automatic.node_id,renamed.machine_revision,{
    node_revision:2,name:automatic.name,settings:{...rename.settings,port:59499},
  });
  const edited = await new AgentConfigService(env).readForExchange("Bearer " + lifecycleToken);
  assert.equal(edited.nodes.find(n=>n.node_id===automatic.node_id)?.issued_certificate,undefined,
    "ordinary settings edits do not inherit member-only certificate authorization");
  await nodes.archive(created.id, automatic.node_id, 13, { node_revision: 3 });
  assert.equal(
    (await orders.repo.read(principal, manual.request_id))
      .authorization_current,
    false,
  );
  await orders.repo.recordCreated(
    manual.request_id,
    originalClaim.claim_id,
    orderURL,
  );
  await assert.rejects(
    () => orders.repo.originalClaim(principal, manual.request_id, true),
    { code: "revision_conflict" },
  );
  const cleanup = (
    await siteDNS.cleanupCandidates(
      env.SITE_DNS_INSTANCE_ID!,
      env.SITE_DNS_ZONE_ID!,
      10,
    )
  )[0]!;
  assert.equal(cleanup.node_id, automatic.node_id);
  assert.equal(
    await siteDNS.claimCleanup(
      cleanup.node_id,
      cleanup.revision,
      crypto.randomUUID(),
    ),
    true,
  );
  await siteDNS.finishCleanup(cleanup.node_id, cleanup.revision + 1, "cleaned");
  assert.equal(
    (
      await siteDNS.cleanupCandidates(
        env.SITE_DNS_INSTANCE_ID!,
        env.SITE_DNS_ZONE_ID!,
        10,
      )
    ).length,
    0,
  );
  await machines.revoke(created.id, 14);
  await assert.rejects(
    () => exchange.receive("Bearer " + lifecycleToken, telemetry),
    { code: "authentication_required" },
  );
  await assert.rejects(
    () => heartbeat.receive(credentialHash, { ...reboot, sequence: 2 }),
    { code: "authentication_required" },
  );
  await assert.rejects(
    () =>
      service.enroll("Bearer " + issued.token, {
        machine_token: lifecycleToken,
      }),
    { code: "enrollment_unavailable" },
  );
  await machines.changeConnection(created.id, 15);
  const resetMachine = await machines.get(created.id);
  assert.equal(resetMachine.enrollment_state, "pending");
  assert.equal(resetMachine.heartbeat, null);
  // Calibration is private to the machine and does not change the Agent configuration.
  await machines.setRecord(created.id, resetMachine.revision, {
    ...resetMachine.record, monthly_traffic_gb: 100, billing_direction: "both",
  });
  const plan = async () => (await usage.traffic({machine_ids: created.id})).items[0]!.quota!;
  const before = await plan();
  assert.equal(before.multiplier, 2);
  const desired = (await machines.get(created.id)).desired_revision;
  await machines.calibrate(created.id, before.revision, {
    period_start: before.period_start, used_bytes: "1250000000",
  });
  const after = await plan();
  assert.equal(after.used, "1250000000");
  assert.equal((await machines.get(created.id)).desired_revision, desired);
  await machines.setRecord(created.id, after.revision, {
    ...resetMachine.record, monthly_traffic_gb: 100, billing_direction: "out",
  });
  assert.equal((await plan()).calibrated_at, null);
  const deleteImpact = await machines.deleteImpact(created.id);
  await machines.changeConnection(
    created.id,
    deleteImpact.machine_revision,
    deleteImpact,
  );
  await assert.rejects(() => machines.get(created.id), { code: "not_found" });
  const seed = async (
    label: string,
    expires = now + 600,
    created = now - 1,
  ) => {
    const machine = crypto.randomUUID(),
      token = "pe_" + (await digest(label)),
      hash = await digest(token);
    await run(
      "INSERT INTO machines(id,owner_id,name,created_at) VALUES($1,$2,$3,$4)",
      [machine, owner.id, label, new Date().toISOString()],
    );
    await run(
      "INSERT INTO machine_enrollments(id,machine_id,token_hash,created_at,expires_at) VALUES($1,$2,$3,$4,$5)",
      [crypto.randomUUID(), machine, hash, created, expires],
    );
    return { machine, token, hash };
  };
  const first = await seed("first"),
    machineToken = "pm_" + (await digest("credential-first"));
  const input = { machine_token: machineToken };
  assert.deepEqual(await service.enroll("Bearer " + first.token, input), {
    machine_id: first.machine,
    replayed: false,
  });
  assert.deepEqual(await service.enroll("Bearer " + first.token, input), {
    machine_id: first.machine,
    replayed: true,
  });
  await assert.rejects(
    () =>
      service.enroll("Bearer " + first.token, {
        machine_token: "pm_" + "f".repeat(64),
      }),
    { code: "enrollment_unavailable" },
  );
  assert.equal(
    (
      await rows("SELECT * FROM machine_credentials WHERE machine_id=$1", [
        first.machine,
      ])
    ).length,
    1,
  );
  const concurrent = await seed("concurrent"),
    credential = await digest("concurrent-credential");
  const competing = await Promise.allSettled([
    repo.consumeEnrollment(concurrent.hash, credential, now),
    repo.consumeEnrollment(
      concurrent.hash,
      await digest("other-credential"),
      now,
    ),
  ]);
  assert.equal(competing.filter((v) => v.status === "fulfilled").length, 1);
  for (const result of competing)
    if (result.status === "rejected")
      assert.equal(result.reason.code, "enrollment_unavailable");
  assert.equal(
    (
      await rows("SELECT * FROM machine_credentials WHERE machine_id=$1", [
        concurrent.machine,
      ])
    ).length,
    1,
  );
  const replay = await seed("same-replay"),
    replayInput = {
      machine_token: "pm_" + (await digest("same-replay-credential")),
    };
  const replayResults = await Promise.all([
    service.enroll("Bearer " + replay.token, replayInput),
    service.enroll("Bearer " + replay.token, replayInput),
  ]);
  assert(replayResults.every((result) => result.machine_id === replay.machine));
  assert(replayResults.some((result) => result.replayed));
  assert.equal(
    (
      await rows("SELECT * FROM machine_credentials WHERE machine_id=$1", [
        replay.machine,
      ])
    ).length,
    1,
  );
  const expired = await seed("expired", now - 1, now - 600);
  await assert.rejects(
    () => repo.consumeEnrollment(expired.hash, awaitHash, now),
    { code: "enrollment_unavailable" },
  );
  const future = await seed("future", now + 600, now + 10);
  await assert.rejects(
    () => repo.consumeEnrollment(future.hash, awaitHash, now),
    { code: "enrollment_unavailable" },
  );
  const capacity = await seed("capacity");
  await assert.rejects(
    () => repo.consumeEnrollment(capacity.hash, awaitHash, now, 1),
    { code: "enrollment_unavailable" },
  );
  assert.equal(
    (
      await rows("SELECT * FROM machine_credentials WHERE machine_id=$1", [
        capacity.machine,
      ])
    ).length,
    0,
  );
  await run(
    "UPDATE machine_credentials SET revoked_at=$1 WHERE machine_id=$2",
    [now, first.machine],
  );
  assert.equal(
    await repo.recoverEnrollment(first.hash, await digest(machineToken), now),
    null,
  );
  await assert.rejects(() => service.enroll("Bearer " + first.token, input), {
    code: "enrollment_unavailable",
  });
  await run("UPDATE members SET status='suspended' WHERE id=$1", [owner.id]);
  await assert.rejects(
    () => repo.consumeEnrollment(capacity.hash, awaitHash, now),
    { code: "enrollment_unavailable" },
  );
  assert.equal(await repo.used("", now), 0);
  await assert.rejects(() => service.enroll(undefined, input), {
    code: "authentication_required",
  });
}
const awaitHash = "a".repeat(64);
