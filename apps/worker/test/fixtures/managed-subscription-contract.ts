import { CircleService } from "../../src/services/circle.ts";
import { CredentialService } from "../../src/services/credentials.ts";
import { RecipePreviewService } from "../../src/services/recipe-preview.ts";
import { recipePreviewStore } from "../../src/repositories/recipe-preview-store.ts";
import { keyCreateSchema } from "@palsproxy/contracts";
import { SiteDNSRepository } from "../../src/repositories/site-dns.ts";
import { PgSiteDNS } from "../../src/repositories/postgres/site-dns.ts";
import { AgentPresenceService } from "../../src/services/agent-presence.ts";
import { AgentTelemetryService } from "../../src/services/agent-telemetry.ts";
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
import { AgentUsageService } from "../../src/services/agent-usage.ts";
import { MachineUsageService } from "../../src/services/machine-usage.ts";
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
  Object.assign(env, {
    SITE_DNS_ENABLED: "true",
    SITE_DNS_INSTANCE_ID: crypto.randomUUID(),
    SITE_DNS_ZONE_ID: "a".repeat(32),
    SITE_DNS_ZONE_NAME: "example.invalid",
    SITE_DNS_TEMPLATE: "*.nodes.example.invalid",
    SITE_DNS_TOKEN: "synthetic-token",
  });
  const dns =
    provider === "d1" ? new SiteDNSRepository(env.DB) : new PgSiteDNS(env);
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
  const share = async (
    visibility: "private" | "circle" | "groups",
    groups: { id: string }[] = [],
  ) => {
    const preview = await sharing.preview(
      source.id,
      sourceSharingProposalSchema.parse({
        sharing: { visibility, groups, excluded_member_ids: [] },
        distribution: null,
      }),
    );
    await sharing.save(source.id, preview.revision, {
      ...preview.proposal,
      preview_token: preview.preview_token,
    });
  };
  const credentials = new CredentialService(env, alice);
  const key = await credentials.createKey(
    keyCreateSchema.parse({
      name: "Built-in preview",
      expires_in_days: 1,
    }),
    "managed-preview-key",
  );
  const keyPrincipal: Principal = {
    id: alice.id,
    role: alice.role,
    kind: "key",
    key_id: key.key.id,
    hash: await digest(key.token),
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
  const pendingDNS = await dns.pending(
    env.SITE_DNS_INSTANCE_ID!,
    env.SITE_DNS_ZONE_ID!,
  );
  assert.equal(
    pendingDNS.length,
    1,
    "sharing before DNS creation must not strand the address on the previous config revision",
  );
  assert.equal(pendingDNS[0]!.node_id, node.node_id);
  assert.deepEqual(pendingDNS[0]!.ipv4, ["8.8.8.8"]);
  // Synthetic provider receipt: this contract checks storage and sharing, not public DNS.
  assert.equal(
    await dns.claim(pendingDNS[0]!, [], "synthetic-authority"),
    true,
  );
  await dns.finish(
    { ...pendingDNS[0]!, revision: pendingDNS[0]!.revision + 1 },
    "configured",
    [],
  );
  assert.deepEqual(configured.nodes[0]!.members, []);
  assert.deepEqual(configured.nodes[0]!.access_owners?.[alice.id], []);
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
    // A fresh, already received heartbeat. A separate database clock can
    // run slightly behind the fixture; future timestamps are rejected.
    const sampled_at = new Date(Date.now() - 1000).toISOString();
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
      members: Object.keys(n.access_owners!).map((member_id) => ({
        member_id,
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
  assert.deepEqual(
    builtin,
    await new RecipePreviewService(env, alice).builtin({
      inputs: input.inputs,
    }),
  );
  assert.equal(builtin.nodes.length, 1);
  assert.equal(builtin.nodes[0].region, "US");
  assert.equal(builtin.nodes[0].region_source, "agent");
  assert(builtin.groups.some((g) => g.id === "openai"));

  const subscription = await subscriptions.create(
    input,
    "managed-subscription-create",
  );
  let sequence = 1;
  const reconcile = async () => {
    const configuration = await agent.readForExchange("Bearer " + agentToken);
    await report(++sequence, configuration.revision);
    return configuration;
  };
  assert.equal(
    (await subscriptions.detail(subscription.id)).managed_usage![0]?.state,
    "pending",
  );
  const initial = (await reconcile()).nodes[0]!;
  const accessA = initial.access_owners![alice.id][0];
  const aliceSecret = initial.members.find(
    (m) => m.member_id === accessA,
  )!.password;
  assert.equal(JSON.stringify(builtin).includes(aliceSecret), false);
  assert.equal(
    (await subscriptions.detail(subscription.id)).managed_usage![0]?.state,
    "synced",
  );
  const secret = await subscriptions.link(subscription.id);
  assert.equal(
    secret.token,
    (
      await new SubscriptionLinksService(env, alice).secret(
        subscription.id,
        "default",
      )
    ).token,
  );
  const download = new SubscriptionDownload(env);
  const output = await download.generate(secret.token, "192.0.2.4");
  assert.equal(output.node_count, 1);
  assert.ok(output.text.includes(aliceSecret));

  const beforeRename = await nodes.get(machine.id, node.node_id);
  const sourceBefore = await new SourceService(env, p).get(source.id);
  const renamed = await nodes.updateFromSharing(machine.id, node.node_id, beforeRename.machine_revision, {
    name: "Renamed listener", settings: beforeRename.node.settings, node_revision: beforeRename.node.revision,
  });
  const sourceAfter = await new SourceService(env, p).get(source.id);
  assert.equal(sourceAfter.revision, sourceBefore.revision + 1);
  assert.equal(sourceAfter.nodes[0]?.name, renamed.name);
  assert.equal(renamed.revision, beforeRename.node.revision);
  const renamedOutput = await download.generate(secret.token, "192.0.2.4");
  assert.equal(renamedOutput.node_count, 1);
  assert.ok(renamedOutput.text.includes(renamed.name) && renamedOutput.text.includes(aliceSecret));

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
  const copy = await subscriptions.clone(
    subscription.id,
    1,
    "Private copy",
    "managed-clone-contract",
  );
  const pair = (await reconcile()).nodes[0]!;
  const accessB = pair.access_owners![alice.id].find((id) => id !== accessA)!;
  const copySecret = pair.members.find(
    (m) => m.member_id === accessB,
  )!.password;
  assert.notEqual(copySecret, aliceSecret);
  const copyToken = (await subscriptions.link(copy.id)).token;
  const configB = await download.generate(copyToken, "192.0.2.5");
  assert.ok(
    configB.text.includes(copySecret) && !configB.text.includes(aliceSecret),
  );
  const meter = new AgentUsageService(env);
  const sample = {
    batch_id: crypto.randomUUID(),
    node_id: pair.node_id,
    epoch: crypto.randomUUID(),
    revision: pair.revision,
    sampled_at: new Date(Date.now() - 20000).toISOString(),
    members: Object.keys(pair.access_owners!).map((member_id) => ({
      member_id,
      upload_bytes: member_id === alice.id ? "12" : "0",
      download_bytes: member_id === alice.id ? "60" : "0",
    })),
    accesses: [
      {
        access_id: accessA,
        member_id: alice.id,
        upload_bytes: "5",
        download_bytes: "20",
      },
      {
        access_id: accessB,
        member_id: alice.id,
        upload_bytes: "7",
        download_bytes: "40",
      },
    ],
  };
  assert.equal(
    (await meter.receive("Bearer " + agentToken, sample)).replayed,
    false,
  );
  assert.equal(
    (await meter.receive("Bearer " + agentToken, sample)).replayed,
    true,
  );
  // Equal owner totals must not conceal a regression or misattribution between grants.
  await assert.rejects(
    meter.receive("Bearer " + agentToken, {
      ...sample,
      batch_id: crypto.randomUUID(),
      accesses: [
        { ...sample.accesses[0], upload_bytes: "4" },
        { ...sample.accesses[1], upload_bytes: "8" },
      ],
    }),
    { code: "usage_batch_conflict" },
  );
  await assert.rejects(
    meter.receive("Bearer " + agentToken, {
      ...sample,
      batch_id: crypto.randomUUID(),
      accesses: [
        { ...sample.accesses[0], access_id: crypto.randomUUID() },
        sample.accesses[1],
      ],
    }),
    { code: "usage_batch_conflict" },
  );
  const first = (await subscriptions.detail(subscription.id))
    .managed_usage![0]!;
  assert.equal(first.down, "20");
  const traffic = await new MachineUsageService(env, p).traffic({
    machine_id: machine.id,
  });
  assert.equal(traffic.items[0]?.subscriptions?.length, 2);
  assert.equal(
    traffic.items[0]?.subscriptions?.find(
      (r) => r.reference === first.reference,
    )?.lifetime.up,
    "5",
  );
  assert.equal(
    traffic.items[0]?.subscriptions?.find(
      (r) => r.reference === first.reference,
    )?.month.down,
    "20",
  );
  assert.equal(JSON.stringify(traffic).includes("Private copy"), false);
  await subscriptions.status(copy.id, 1, "paused");
  assert.deepEqual((await reconcile()).nodes[0]!.members, initial.members);
  await subscriptions.status(copy.id, 2, "active");
  assert.deepEqual((await reconcile()).nodes[0]!.members, pair.members);
  await subscriptions.status(copy.id, 3, "paused");
  await subscriptions.rotate(copy.id, 4);
  assert.deepEqual((await reconcile()).nodes[0]!.members, initial.members);
  await subscriptions.status(copy.id, 5, "active");
  const changed = (await reconcile()).nodes[0]!;
  assert.ok(changed.members.some((m) => m.password === aliceSecret));
  assert.ok(!changed.members.some((m) => m.password === copySecret));
  assert.equal(
    (await subscriptions.detail(copy.id)).managed_usage![0]?.down,
    "40",
  );
  await assert.rejects(() => download.generate(copyToken, "192.0.2.5"));
  await subscriptions.remove(copy.id, 6);
  assert.deepEqual((await reconcile()).nodes[0]!.members, initial.members);
  // Old prepared bytes must fail at the final delivery transaction after sharing is withdrawn.
  await share("private");
  await assert.rejects(() => keyPreview.builtin({ inputs: input.inputs }));
  await assert.rejects(
    () =>
      recipePreviewStore(env).assertCurrent(
        keyPrincipal,
        null,
        null,
        [{ id: source.id, revision: prepared.guard.source_revision }],
        [prepared.guard],
      ),
    { code: "revision_conflict" },
  );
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
  assert.deepEqual(removed.nodes[0]?.members, []);
  await share("circle");
  const restored = await agent.readForExchange("Bearer " + agentToken);
  const replacement = restored.nodes[0]!.members[0]!.password;
  assert.notEqual(replacement, aliceSecret);
  await assert.rejects(() => download.generate(secret.token, "192.0.2.4"), {
    code: "subscription_required_source",
  });
  await report(++sequence, restored.revision);
  const next = await download.generate(secret.token, "192.0.2.4");
  assert.ok(next.text.includes(replacement));
  assert.equal(next.text.includes(aliceSecret), false);

  // No Agent exchange between withdrawal and re-grant: the stale secret
  // must still be rejected and publication must wait for a new ACK.
  await share("private");
  await share("circle");
  const rapid = await agent.readForExchange("Bearer " + agentToken);
  assert.ok(rapid.revision > restored.revision);
  assert.notEqual(rapid.nodes[0]!.members[0]!.password, replacement);
  await assert.rejects(() => download.generate(secret.token, "192.0.2.4"));
  await report(++sequence, rapid.revision);
  assert.ok(
    (await download.generate(secret.token, "192.0.2.4")).text.includes(
      rapid.nodes[0]!.members[0]!.password,
    ),
  );

  // Group updates replace their roster atomically. Losing just one of
  // several grants must not disconnect an otherwise authorized subscription.
  const circle = new CircleService(env, p);
  const g1 = await circle.createGroup("First group", "managed-group-one");
  const g2 = await circle.createGroup("Second group", "managed-group-two");
  for (const g of [g1, g2]) await circle.setGroupMembers(g.id, 1, [alice.id]);
  await share("groups", [{ id: g1.id }, { id: g2.id }]);
  await circle.setGroupMembers(g1.id, 2, []);
  const retained = await reconcile();
  assert.deepEqual(retained.nodes[0]!.members, rapid.nodes[0]!.members);
  await circle.setGroupMembers(g2.id, 2, []);
  await circle.setGroupMembers(g2.id, 3, [alice.id]);
  const rejoined = await reconcile();
  assert.notEqual(
    rejoined.nodes[0]!.members[0]!.password,
    rapid.nodes[0]!.members[0]!.password,
  );
  await share("circle");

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
  // A replacement selected by "all" must not require saving the subscription
  // again. Its member seed must never be returned while waiting for Agent ACK.
  const replacementNode = await nodes.provisionIdempotent(
    machine.id,
    (await machines.get(machine.id)).revision,
    {
      name: "Replacement",
      settings: {
        protocol: "trojan",
        listen: "127.0.0.1",
        port: 8444,
        server: "replacement.example.invalid",
        server_port: 443,
        server_name: "replacement.example.invalid",
        certificate_ref: "main",
      },
    },
    "managed-replacement",
  );
  const idle = await reconcile();
  assert.equal(idle.nodes[0]?.node_id, replacementNode.node_id);
  assert.deepEqual(idle.nodes[0]?.members, []);
  await assert.rejects(() => download.generate(secret.token, "192.0.2.4"), {
    code: "managed_source_changed",
  });
  const followed = await reconcile();
  const ids = followed.nodes[0]!.access_owners![alice.id];
  assert.equal(ids.length, 1);
  assert.notEqual(ids[0], accessA);
  const credential = followed.nodes[0]!.members.find(
    (m) => m.member_id === ids[0],
  )!;
  const refreshed = await download.generate(secret.token, "192.0.2.4");
  assert.equal(refreshed.node_count, 1);
  assert.ok(refreshed.text.includes(credential.password));
  assert.equal((await reconcile()).revision, followed.revision);

  // Old debits survive policy changes, and a direction change is effective
  // only from the exact control revision acknowledged by the Agent.
  const beforeMeter = await machines.get(machine.id);
  await machines.setRecord(machine.id, beforeMeter.revision, {
    ...beforeMeter.record,
    billing_direction: "both",
  });
  const metered = await reconcile();
  assert.ok(metered.meter_revision);
  const priorQuota = await subscriptions.get(subscription.id);
  assert.equal(priorQuota.usage?.charged_down, "20");
  await assert.rejects(
    subscriptions.update(subscription.id, priorQuota.revision, {
      ...input,
      quota: { mode: "once", bytes: "25" },
    }),
    { code: "quota_would_stop" },
  );
  await subscriptions.update(subscription.id, priorQuota.revision, {
    ...input,
    inputs: input.inputs.map((entry) => ({ ...entry, required: false })),
    quota: { mode: "once", bytes: "100" },
  });
  const signed = await reconcile();
  const reading = {
    batch_id: crypto.randomUUID(),
    node_id: replacementNode.node_id,
    epoch: crypto.randomUUID(),
    control_revision: metered.meter_revision,
    revision: signed.nodes[0]!.revision,
    sampled_at: new Date(Date.now() - 15000).toISOString(),
    members: Object.keys(signed.nodes[0]!.access_owners!).map((member_id) => ({
      member_id,
      upload_bytes: member_id === alice.id ? "3" : "0",
      download_bytes: member_id === alice.id ? "35" : "0",
    })),
    accesses: [
      {
        access_id: ids[0],
        member_id: alice.id,
        upload_bytes: "3",
        download_bytes: "35",
      },
    ],
  };
  await meter.receive("Bearer " + agentToken, reading);
  assert.equal(
    (await meter.receive("Bearer " + agentToken, reading)).replayed,
    true,
  );
  const spent = await subscriptions.detail(subscription.id);
  assert.equal(spent.usage?.charged_up, "11");
  assert.equal(spent.usage?.charged_down, "90");
  assert.equal(spent.usage?.remaining, "0");
  assert.equal(spent.usage?.exhausted, true);
  assert.deepEqual((await reconcile()).nodes[0]!.members, []);
  const empty = await download.generate(secret.token, "192.0.2.4");
  assert.equal(empty.node_count, 0);
  assert.equal(empty.info.standard, "upload=11; download=90; total=100");
  assert.match(empty.text, /MATCH,REJECT/);
  assert.match(empty.text, /DOMAIN-SUFFIX,lan,DIRECT/);
  assert.match(empty.text, /IP-CIDR,192.168.0.0\/16,DIRECT/);
  assert.ok(!empty.text.includes(credential.password));
  await change("pause_distribution");
  const skipped = await download.generate(secret.token, "192.0.2.4");
  assert.equal(skipped.node_count, 0);
  assert.equal(skipped.info.standard, empty.info.standard);
  await change("resume_distribution");
  const credit = { period: spent.usage!.period, bytes: "10" };
  await subscriptions.adjust(
    subscription.id,
    spent.revision,
    credit,
    "same-adjustment-key",
  );
  await subscriptions.adjust(
    subscription.id,
    spent.revision,
    credit,
    "same-adjustment-key",
  );
  const recovered = await subscriptions.detail(subscription.id);
  assert.equal(recovered.usage?.remaining, "9");
  assert.equal(
    (await reconcile()).nodes[0]!.members[0]?.password,
    credential.password,
  );
  const active = await download.generate(secret.token, "192.0.2.4");
  assert.match(active.text, /\[2x\]/);
  assert.equal(active.info.standard, "upload=11; download=90; total=110");
  await subscriptions.update(subscription.id, recovered.revision, {
    ...input,
    quota: {
      mode: "monthly",
      bytes: "150",
      reset_day: 31,
      timezone: "Asia/Shanghai",
    },
  });
  const monthly = await subscriptions.detail(subscription.id);
  assert.equal(monthly.usage?.remaining, "49");
  assert.deepEqual((await reconcile()).meter_boundaries, [
    monthly.usage?.reset_at,
  ]);
  await assert.rejects(
    subscriptions.adjust(
      subscription.id,
      monthly.revision,
      { period: "old", bytes: "1" },
      "stale-period-adjust",
    ),
    { code: "period_changed" },
  );
  await subscriptions.status(subscription.id, monthly.revision, "paused");
  await subscriptions.adjust(
    subscription.id,
    monthly.revision + 1,
    { period: monthly.usage!.period, bytes: "5" },
    "paused-quota-extra",
  );
  assert.deepEqual((await reconcile()).nodes[0]!.members, []);
  await assert.rejects(download.generate(secret.token, "192.0.2.4"), {
    code: "not_found",
  });
  // Advance just this subscription past a simulated rollover in the isolated fixture.
  const stored = await subscriptions.owned(subscription.id);
  const previous = JSON.parse(stored.quota_policy!);
  const boundary = Math.floor(Date.now() / 1000) - 5;
  const due = JSON.stringify({ ...previous, due: boundary, end: boundary });
  if (provider === "d1")
    await env
      .DB!.prepare("UPDATE subscriptions SET quota_policy=? WHERE id=?")
      .bind(due, subscription.id)
      .run();
  else
    await env.PG!.transaction((tx) =>
      tx.query("UPDATE subscriptions SET quota_policy=$1 WHERE id=$2", [
        due,
        subscription.id,
      ]),
    );
  const renewed = await subscriptions.detail(subscription.id);
  assert.equal(renewed.usage?.period, String(boundary));
  assert.equal(renewed.usage?.extra, "0");
  assert.equal(renewed.usage?.remaining, "150");
  assert.deepEqual((await reconcile()).nodes[0]!.members, []);
  const late = {
    ...reading,
    batch_id: crypto.randomUUID(),
    sampled_at: new Date((boundary - 1) * 1000).toISOString(),
    members: reading.members.map((m) =>
      m.member_id === alice.id ? { ...m, upload_bytes: "4" } : m,
    ),
    accesses: [{ ...reading.accesses[0], upload_bytes: "4" }],
  };
  await meter.receive("Bearer " + agentToken, late);
  assert.equal(
    (await subscriptions.detail(subscription.id)).usage?.remaining,
    "150",
  );
  await subscriptions.status(subscription.id, renewed.revision, "active");
  const renewedConfig = await reconcile();
  assert.equal(
    renewedConfig.nodes[0]!.members[0]?.password,
    credential.password,
  );
  await meter.receive("Bearer " + agentToken, {
    ...reading,
    batch_id: crypto.randomUUID(),
    epoch: crypto.randomUUID(),
    revision: renewedConfig.nodes[0]!.revision,
    sampled_at: new Date().toISOString(),
  });
  assert.equal(
    (await subscriptions.detail(subscription.id)).usage?.remaining,
    "74",
  );
  assert.equal(
    (await download.generate(secret.token, "192.0.2.4")).info.standard,
    "upload=6; download=70; total=150",
  );

  // A second listener must not invalidate the first one's heartbeat while
  // waiting for its certificate or its first per-subscription credential.
  const authorization = "Bearer " + agentToken;
  const telemetry = new AgentTelemetryService(env);
  const acknowledge = (config: typeof configured, live = config.nodes) => {
    const sample = {
      boot_id,
      sequence: ++sequence,
      applied_revision: config.revision,
      sampled_at: new Date(Date.now() - 1000).toISOString(),
    };
    return telemetry.receive(authorization, {
      heartbeat: {
        ...sample,
        core_state: "running",
        agent_version: "contract",
      },
      presence: {
        ...sample,
        coverage: "core_excludes_loopback",
        nodes: live.map((n) => ({
          node_id: n.node_id,
          revision: n.revision,
          members: Object.keys(n.access_owners!).map((member_id) => ({
            member_id,
            active_ips: 0,
          })),
        })),
      },
    });
  };
  const addQUIC = async (port: number) =>
    nodes.provisionIdempotent(
      machine.id,
      (await machines.get(machine.id)).revision,
      {
        name: "Hysteria " + port,
        settings: {
          protocol: "hysteria2",
          listen: "127.0.0.1",
          port,
          server: "quic.example.invalid",
          server_port: port,
          server_name: "quic.example.invalid",
          certificate_ref: "main",
        },
      },
      "managed-quic-" + port,
    );
  env.SITE_DNS_CERTIFICATES_ENABLED = "true";
  const waiting = await addQUIC(8445);
  const pending = await agent.readForExchange(authorization);
  assert.deepEqual(
    pending.nodes.map((n) => n.node_id),
    [replacementNode.node_id],
  );
  const csr = (await agent.read(authorization)).nodes.find(
    (n) => n.node_id === waiting.node_id,
  )!;
  assert.ok(csr);
  await assert.rejects(() => acknowledge(pending, [csr]), {
    code: "presence_conflict",
  });
  assert.equal((await acknowledge(pending)).accepted, true);
  const existing = await download.generate(secret.token, "192.0.2.4");
  assert.equal(existing.node_count, 1);
  assert.ok(existing.text.includes(credential.password));

  // A locally provisioned certificate needs no CSR. "All" can now append a
  // binding while only the original listener is running.
  env.SITE_DNS_CERTIFICATES_ENABLED = "false";
  const quic = await addQUIC(8446);
  const unbound = await agent.readForExchange(authorization);
  assert.deepEqual(
    unbound.nodes.map((n) => n.node_id),
    [replacementNode.node_id],
  );
  assert.equal((await acknowledge(unbound)).accepted, true);
  await assert.rejects(() => download.generate(secret.token, "192.0.2.4"), {
    code: "managed_source_changed",
  });
  const bound = await agent.readForExchange(authorization);
  assert.equal(bound.nodes.length, 2);
  const listener = bound.nodes.find((n) => n.node_id === quic.node_id)!;
  assert.equal(listener.access_owners![alice.id].length, 1);
  // An in-flight ACK for the previous revision is ignored, not committed.
  assert.equal((await acknowledge(unbound)).accepted, false);
  await assert.rejects(() => download.generate(secret.token, "192.0.2.4"));
  await assert.rejects(() => acknowledge(bound, unbound.nodes), {
    code: "presence_conflict",
  });
  assert.equal((await acknowledge(bound)).accepted, true);
  const both = await download.generate(secret.token, "192.0.2.4");
  assert.equal(both.node_count, 2);
  assert.ok(both.text.includes(listener.members[0]!.password));
  await state.set(
    machine.id,
    quic.node_id,
    (await machines.get(machine.id)).revision,
    {
      node_revision: listener.revision,
      paused: true,
    },
  );
  const paused = await agent.readForExchange(authorization);
  assert.deepEqual(
    paused.nodes.map((n) => n.node_id),
    [replacementNode.node_id],
  );
  await assert.rejects(() => acknowledge(paused, [listener]), {
    code: "presence_conflict",
  });
  assert.equal((await acknowledge(paused)).accepted, true);
  assert.equal(
    (await download.generate(secret.token, "192.0.2.4")).node_count,
    1,
  );
}
