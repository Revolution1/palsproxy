import { CredentialService } from "../../src/services/credentials.ts";
import { RecipePreviewService } from "../../src/services/recipe-preview.ts";
import { recipePreviewStore } from "../../src/repositories/recipe-preview-store.ts";
import { keyCreateSchema } from "@palsproxy/contracts";
import { SiteDNSRepository } from "../../src/repositories/site-dns.ts";
import { PgSiteDNS } from "../../src/repositories/postgres/site-dns.ts";
import { AgentPresenceService } from "../../src/services/agent-presence.ts";
import { AgentControlSnapshotService } from "../../src/services/agent-control-snapshot.ts";
import { NodeStateService } from "../../src/services/node-state.ts";
import { NodeHealthService } from "../../src/services/node-health.ts";
import { SourceLifecycleService } from "../../src/services/source-lifecycle.ts";
import { SourceGovernanceService } from "../../src/services/source-governance.ts";
import { SourceUsageService } from "../../src/services/source-usage.ts";
import { SourceHistoryService } from "../../src/services/source-history.ts";
import { SourceNodeMetadataService } from "../../src/services/source-node-metadata.ts";
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import {
  sourceSharingProposalSchema,
  subscriptionInputSchema,
} from "@palsproxy/contracts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import type { Principal } from "../../src/services/principal.ts";
import { MachineService } from "../../src/services/machines.ts";
import { MachineEnrollmentService } from "../../src/services/machine-enrollment.ts";
import { NodeConfigService } from "../../src/services/node-configs.ts";
import { AgentConfigService } from "../../src/services/agent-configs.ts";
import { heartbeatStore } from "../../src/repositories/heartbeat-store.ts";
import { SourceService } from "../../src/services/sources.ts";
import { SourceSharingService } from "../../src/services/source-sharing.ts";
import { ManagedSourceReader } from "../../src/services/managed-source-reader.ts";
import { managedSourceStore } from "../../src/repositories/managed-source-store.ts";
import { sourceDeliveryStore } from "../../src/repositories/source-delivery-store.ts";
import { SubscriptionService } from "../../src/services/subscriptions.ts";
import { SubscriptionLinksService } from "../../src/services/subscription-links.ts";
import { SubscriptionDownload } from "../../src/services/subscription-download.ts";
import { SubscriptionGenerationService } from "../../src/services/subscription-generation.ts";
export async function managedSubscriptionContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const f = await identityDatabase(t, provider),
    { env } = f;
  if (provider === "postgres") env.POSTGRES_FEATURE_SET = "identity-preview";
  env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  await initialize(
    instanceStore(env),
    {
      siteName: "Subscriptions",
      ownerName: "Owner",
      ownerEmail: "subscription@example.invalid",
    },
    "subscription-instance-setup",
  );
  const auth = await AuthService.create(env),
    token = await auth.bootstrap(
      "subscription@example.invalid",
      "subscription-long-password",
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
  const now = Math.floor(Date.now() / 1000),
    invitation = crypto.randomUUID(),
    invitationHash = await digest(invitation);
  await f.invite(invitation, invitationHash, p.id, now);
  const aid = await authStore(env).bindGithub(
      {
        state_hash: "state",
        verifier_hash: "verifier",
        invitation_hash: invitationHash,
        bootstrap_member_id: null,
        policy_epoch: auth.policy.github_epoch,
        expires_at: now + 60,
      },
      "subscription-alice",
      "subscription-alice@example.invalid",
      "Alice",
      now,
    ),
    hash = await digest("subscription-alice-session");
  await authStore(env).issue(
    hash,
    aid,
    "github",
    auth.policy.github_epoch,
    0,
    now,
  );
  const alice: Principal = {
    id: aid,
    role: "member",
    kind: "session",
    hash,
    created_at: now,
  };
  const machines = new MachineService(env, p);
  const machine = await machines.create(
    { name: "Shared managed Trojan" },
    "managed-machine-create",
  );
  const enrollment = await machines.issueEnrollment(
    machine.id,
    1,
    "managed-machine-enrollment",
  );
  const agentToken = "pm_" + (await digest("managed-subscription-agent"));
  await new MachineEnrollmentService(env).enroll("Bearer " + enrollment.token, {
    machine_token: agentToken,
  });
  Object.assign(env, { SITE_DNS_ENABLED: "true", SITE_DNS_INSTANCE_ID: crypto.randomUUID(), SITE_DNS_ZONE_ID: "a".repeat(32), SITE_DNS_ZONE_NAME: "example.invalid", SITE_DNS_TEMPLATE: "*.nodes.example.invalid", SITE_DNS_TOKEN: "synthetic-token" });
  const dns = provider === "d1" ? new SiteDNSRepository(env.DB) : new PgSiteDNS(env);
  const nodes = new NodeConfigService(env, p);
  const node = await nodes.provisionIdempotent(
    machine.id,
    3,
    {
      name: "Trojan",
      settings: {
        protocol: "trojan",
        listen: "127.0.0.1",
        port: 8443,
        server: "8.8.8.8",
        server_port: 443,
        server_name: "managed.example.invalid",
        certificate_ref: "main",
      },
    },
    "managed-node-create",
  );
  const source = await new SourceService(env, p).get(machine.id);
  assert.equal(source.kind, "managed");
  assert.equal(source.managed_machine_id, machine.id);
  assert.equal(source.nodes[0]?.id, node.node_id);
  await assert.rejects(() => new SourceService(env, alice).get(source.id), {
    code: "not_found",
  });
  const sharing = new SourceSharingService(env, p);
  const share = async (visibility: "private" | "circle") => {
    const preview = await sharing.preview(
      source.id,
      sourceSharingProposalSchema.parse({
        sharing: { visibility, groups: [], excluded_member_ids: [] },
        distribution: null,
      }),
    );
    await sharing.save(source.id, preview.revision, {
      ...preview.proposal,
      preview_token: preview.preview_token,
    });
  };
  const credentials = new CredentialService(env, alice);
  const key = await credentials.createKey(keyCreateSchema.parse({
    name: "Built-in preview", expires_in_days: 1,

  }), "managed-preview-key");
  const keyPrincipal: Principal = {
    id: alice.id, role: alice.role, kind: "key", key_id: key.key.id, hash: await digest(key.token),
      created_at: key.key.created_at,
  };
  const keyPreview = new RecipePreviewService(env, keyPrincipal);
  await share("circle");
  assert.equal(
    (await new SourceService(env, alice).get(source.id)).nodes.length,
    1,
  );
  const agent = new AgentConfigService(env);
  const configured = await agent.readForExchange("Bearer " + agentToken);
  const pendingDNS = await dns.pending(env.SITE_DNS_INSTANCE_ID!, env.SITE_DNS_ZONE_ID!);
  assert.equal(pendingDNS.length, 1, "sharing before DNS creation must not strand the address on the previous config revision");
  assert.equal(pendingDNS[0]!.node_id, node.node_id);
  assert.deepEqual(pendingDNS[0]!.ipv4, ["8.8.8.8"]);
  // Synthetic provider receipt: this contract checks storage and sharing, not public DNS.
  assert.equal(await dns.claim(pendingDNS[0]!, [], "synthetic-authority"), true);
  await dns.finish({ ...pendingDNS[0]!, revision: pendingDNS[0]!.revision + 1 }, "configured", []);
  const aliceSecret = configured.nodes[0]!.members.find(
    (m) => m.member_id === alice.id,
  )!.password;
  const ownerSecret = configured.nodes[0]!.members.find(
    (m) => m.member_id === p.id,
  )!.password;
  assert.notEqual(aliceSecret, ownerSecret);
  assert.equal(
    JSON.stringify(await new SourceService(env, alice).get(source.id)).includes(
      aliceSecret,
    ),
    false,
  );
  const input = subscriptionInputSchema.parse({
    name: "Managed daily",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  });
  const subscriptions = new SubscriptionService(env, keyPrincipal);
  await assert.rejects(() =>
    subscriptions.create(input, "managed-before-agent-ack"),
  );
  const heartbeats = heartbeatStore(env),
    boot_id = crypto.randomUUID();
  const report = async (sequence: number, revision: number) => {
    const sampled_at = new Date().toISOString();
    assert.deepEqual(
      await heartbeats.receive(
        await digest(agentToken),
        {
          boot_id,
          sequence,
          sampled_at,
          applied_revision: revision,
          core_state: "running",
          agent_version: "contract",
          observed_region: "US",
        },
        sampled_at,
      ),
      { accepted: true },
    );
  };
  await report(1, configured.revision);
  const presenceService = new AgentPresenceService(env);
  const presenceInput = {
    boot_id,
    sequence: 1,
    applied_revision: configured.revision,
    sampled_at: new Date().toISOString(),
    coverage: "core_excludes_loopback",
    nodes: configured.nodes.map((n) => ({
      node_id: n.node_id,
      revision: n.revision,
      members: n.members.map((m) => ({
        member_id: m.member_id,
        active_ips: 0,
      })),
    })),
  };
  assert.deepEqual(
    await presenceService.receive("Bearer " + agentToken, presenceInput),
    { ok: true },
  );
  assert.deepEqual(
    await presenceService.receive("Bearer " + agentToken, presenceInput),
    { ok: true },
  );
  await assert.rejects(
    () =>
      presenceService.receive("Bearer " + agentToken, {
        ...presenceInput,
        sequence: 2,
      }),
    { code: "presence_conflict" },
  );
  const control = await new AgentControlSnapshotService(env).read(
    "Bearer " + agentToken,
  );
  assert.equal(control.configuration.machine_id, machine.id);
  assert.equal(control.configuration.revision, configured.revision);
  const prepared = await new ManagedSourceReader(env, alice).prepare(source.id);
  await managedSourceStore(env).assertCurrent(alice, prepared.guard);
  const builtin = await keyPreview.builtin({ inputs: input.inputs });
  assert.deepEqual(builtin, await new RecipePreviewService(env, alice).builtin({ inputs: input.inputs }));
  assert.equal(builtin.nodes.length, 1);
  assert.equal(builtin.nodes[0].region, "US");
  assert.equal(builtin.nodes[0].region_source, "agent");
  assert(builtin.groups.some(g => g.id === "openai"));
  for (const secret of [aliceSecret, ownerSecret]) assert.equal(JSON.stringify(builtin).includes(secret), false);
  const subscription = await subscriptions.create(
    input,
    "managed-subscription-create",
  );
  const secret = await subscriptions.link(subscription.id);
  assert.equal(secret.token, (await new SubscriptionLinksService(env, alice).secret(
    subscription.id,
    "default",
  )).token);
  const download = new SubscriptionDownload(env);
  const output = await download.generate(secret.token, "192.0.2.4");
  assert.equal(output.node_count, 1);
  assert.ok(output.text.includes(aliceSecret));
  assert.equal(output.text.includes(ownerSecret), false);
  const generation = new SubscriptionGenerationService(env);
  await generation.repo.initialize();
  const [lease] = await generation.repo.claim();
  assert.ok(lease);
  assert.equal(await generation.execute(lease), true);
  assert.equal(
    (
      await generation.repo.read(
        alice,
        subscription.id,
        subscription.revision,
        "",
      )
    ).state?.status,
    "succeeded",
  );
  // Old prepared bytes must fail at the final delivery transaction after sharing is withdrawn.
  await share("private");
  await assert.rejects(() => keyPreview.builtin({ inputs: input.inputs }));
  await assert.rejects(() => recipePreviewStore(env).assertCurrent(
    keyPrincipal, null, null, [{ id: source.id, revision: prepared.guard.source_revision }], [prepared.guard],
  ), { code: "revision_conflict" });
  await assert.rejects(
    () => managedSourceStore(env).assertCurrent(alice, prepared.guard),
    { code: "managed_source_changed" },
  );
  await assert.rejects(() =>
    sourceDeliveryStore(env).recordDistribution(
      alice,
      [{ id: source.id, revision: prepared.guard.source_revision }],
      { revision: 0, groups: [] },
      Date.now(),
      [prepared.guard],
    ),
  );
  await assert.rejects(() => download.generate(secret.token, "192.0.2.4"), {
    code: "subscription_required_source",
  });
  const removed = await agent.readForExchange("Bearer " + agentToken);
  assert.equal(
    removed.nodes[0]?.members.some((m) => m.member_id === alice.id),
    false,
  );
  assert.equal(
    removed.nodes[0]?.members.find((m) => m.member_id === p.id)?.password,
    ownerSecret,
  );
  await share("circle");
  const restored = await agent.readForExchange("Bearer " + agentToken);
  const replacement = restored.nodes[0]!.members.find(
    (m) => m.member_id === alice.id,
  )!.password;
  assert.notEqual(replacement, aliceSecret);
  await assert.rejects(() => download.generate(secret.token, "192.0.2.4"), {
    code: "subscription_required_source",
  });
  await report(2, restored.revision);
  const next = await download.generate(secret.token, "192.0.2.4");
  assert.ok(next.text.includes(replacement));
  assert.equal(next.text.includes(aliceSecret), false);

  const sources = new SourceService(env, p);
  const usage = new SourceUsageService(env, p);
  const details = await usage.list(source.id);
  assert.equal(details.summary.source_kind, "managed");
  assert.equal(details.summary.node_count, 1);
  assert.equal(details.budget, null);
  assert.ok(
    details.items.some(
      (item) => item.member_id === alice.id && item.distribution_count >= 2,
    ),
  );
  await assert.rejects(() =>
    new SourceUsageService(env, alice).list(source.id),
  );
  const current = await sources.get(source.id);
  assert.equal(
    (
      await usage.summaries({
        sources: [{ id: source.id, revision: current.revision }],
      })
    ).items[0].budget,
    null,
  );
  await new SourceNodeMetadataService(env, p).update(
    source.id,
    node.node_id,
    current.revision,
    { region: "JP", tags: ["shared"] },
    "managed-metadata",
  );
  assert.equal((await sources.get(source.id)).nodes[0].metadata?.region, "JP");
  const lifecycle = new SourceLifecycleService(env, p);
  const initialImpact = await lifecycle.impact(source.id);
  assert.equal(initialImpact.managed_nodes, 1);
  assert.equal(initialImpact.active_subscriptions, 1);
  assert.equal(initialImpact.other_subscriptions, 1);
  await assert.rejects(
    () =>
      lifecycle.update(
        source.id,
        initialImpact.revision,
        "delete",
        initialImpact.impact_token,
      ),
    { code: "source_managed_lifecycle" },
  );
  await assert.rejects(() =>
    new SourceLifecycleService(env, alice).impact(source.id),
  );
  const change = async (
    action:
      "pause_distribution" | "resume_distribution" | "archive" | "restore",
  ) => {
    const impact = await lifecycle.impact(source.id);
    await lifecycle.update(
      source.id,
      impact.revision,
      action,
      impact.impact_token,
    );
  };
  let sequence = 2;
  const reconcile = async () => {
    const configuration = await agent.readForExchange("Bearer " + agentToken);
    await report(++sequence, configuration.revision);
    return configuration;
  };
  for (const [disable, enable] of [
    ["pause_distribution", "resume_distribution"],
    ["archive", "restore"],
  ] as const) {
    await change(disable);
    await assert.rejects(() => download.generate(secret.token, "192.0.2.4"), {
      code: "subscription_required_source",
    });
    const empty = await reconcile();
    assert.equal(empty.nodes[0].members.length, 0);
    await change(enable);
    await reconcile();
    assert.equal(
      (await download.generate(secret.token, "192.0.2.4")).node_count,
      1,
    );
  }
  const governance = new SourceGovernanceService(env, p);
  await assert.rejects(async () =>
    new SourceGovernanceService(env, alice).update(
      source.id,
      (await sources.get(source.id)).revision,
      { action: "quarantine", reason: "contract" },
    ),
  );
  await governance.update(source.id, (await sources.get(source.id)).revision, {
    action: "quarantine",
    reason: "contract",
  });
  assert.equal(
    (await governance.list({ source_id: source.id })).items[0].governance
      ?.state,
    "quarantined",
  );
  await assert.rejects(() => download.generate(secret.token, "192.0.2.4"), {
    code: "subscription_required_source",
  });
  assert.equal((await reconcile()).nodes[0].members.length, 0);
  await assert.rejects(() => change("resume_distribution"));
  await governance.update(source.id, (await sources.get(source.id)).revision, {
    action: "release",
    reason: "reviewed",
  });
  assert.equal((await sources.get(source.id)).distribution_paused, true);
  await assert.rejects(() => download.generate(secret.token, "192.0.2.4"), {
    code: "subscription_required_source",
  });
  await change("resume_distribution");
  await reconcile();
  assert.equal(
    (await download.generate(secret.token, "192.0.2.4")).node_count,
    1,
  );
  assert.equal((await sources.get(source.id)).governance?.state, "clear");
  const history = await new SourceHistoryService(env, p).history(source.id);
  assert.ok(
    history.items.some((item) => item.action === "source.pause_distribution"),
  );
  assert.ok(history.items.some((item) => item.action === "source.quarantined"));

  const state = new NodeStateService(env, p),
    health = new NodeHealthService(env, p);
  const activeHealth = await health.read(machine.id, node.node_id);
  assert.equal(activeHealth.mode, "active");
  assert.ok(
    activeHealth.layers
      .filter((layer) => ["handshake", "egress"].includes(layer.layer))
      .every((layer) => layer.state !== "reported"),
  );
  const beforePause = await machines.get(machine.id),
    nodeRevision = (await nodes.get(machine.id, node.node_id)).node.revision;
  await assert.rejects(() =>
    new NodeStateService(env, alice).set(
      machine.id,
      node.node_id,
      beforePause.revision,
      { node_revision: nodeRevision, paused: true },
    ),
  );
  await state.set(machine.id, node.node_id, beforePause.revision, {
    node_revision: nodeRevision,
    paused: true,
  });
  await assert.rejects(
    () =>
      state.set(machine.id, node.node_id, beforePause.revision, {
        node_revision: nodeRevision,
        paused: false,
      }),
    { code: "revision_conflict" },
  );
  assert.equal((await health.read(machine.id, node.node_id)).mode, "paused");
  assert.equal(
    (await agent.readForExchange("Bearer " + agentToken)).nodes.length,
    0,
  );
  assert.equal((await usage.list(source.id)).summary.node_count, 0);
  await assert.rejects(() => download.generate(secret.token, "192.0.2.4"));
  await state.set(
    machine.id,
    node.node_id,
    (await machines.get(machine.id)).revision,
    { node_revision: nodeRevision, paused: false },
  );
  await reconcile();
  assert.equal((await health.read(machine.id, node.node_id)).mode, "active");
  assert.equal(
    (await download.generate(secret.token, "192.0.2.4")).node_count,
    1,
  );
  await nodes.archive(
    machine.id,
    node.node_id,
    (await machines.get(machine.id)).revision,
    {
      node_revision: (await nodes.get(machine.id, node.node_id)).node.revision,
    },
  );
  assert.equal((await health.read(machine.id, node.node_id)).mode, "archived");
  assert.equal((await lifecycle.impact(source.id)).managed_nodes, 0);
  assert.equal(
    (await agent.readForExchange("Bearer " + agentToken)).nodes.length,
    0,
  );
  await assert.rejects(() => download.generate(secret.token, "192.0.2.4"));
}
