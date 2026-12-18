import { parse } from "yaml";
import { SourceUsageService } from "../../src/services/source-usage.ts";
import { SubscriptionOutput } from "../../src/services/subscription-output.ts";
import { SubscriptionDownload } from "../../src/services/subscription-download.ts";
import { SubscriptionConfigurationService } from "../../src/services/subscription-configuration.ts";
import { RecipeService } from "../../src/services/recipes.ts";
import { RecipeApplicationService } from "../../src/services/recipe-application.ts";
import { SubscriptionService } from "../../src/services/subscriptions.ts";
import { SourceNodeMetadataService } from "../../src/services/source-node-metadata.ts";
import { SourceHistoryService } from "../../src/services/source-history.ts";
import { sourceSyncStore } from "../../src/repositories/source-sync-store.ts";
import { SourceFetcher } from "../../src/adapters/source-fetch.ts";
import { RecipePreviewService } from "../../src/services/recipe-preview.ts";
import { CredentialService } from "../../src/services/credentials.ts";
import { CircleService } from "../../src/services/circle.ts";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { keyCreateSchema, sourceCreateSchema } from "@palsproxy/contracts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { SourceService } from "../../src/services/sources.ts";
import type { Principal } from "../../src/services/principal.ts";
import { unseal } from "../../src/crypto/secrets.ts";
export async function sourceServiceContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const fixture = await identityDatabase(t, provider);
  const { env } = fixture;
  env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  await initialize(
    instanceStore(env),
    {
      siteName: "Sources",
      ownerName: "Owner",
      ownerEmail: "source-service@example.invalid",
    },
    "source-service-setup",
  );
  const auth = await AuthService.create(env),
    token = await auth.bootstrap(
      "source-service@example.invalid",
      "source-service-long-password",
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
  const input = sourceCreateSchema.parse({
    name: "Trojan source",
    kind: "manual",
    nodes: [
      {
        name: "Tokyo",
        protocol: "trojan",
        server: "synthetic.invalid",
        sni: "synthetic.invalid",
        port: 443,
        password: "synthetic-trojan-secret",
      },
    ],
  });
  if (input.kind !== "manual") throw Error("fixture");
  const svc = new SourceService(env, p),
    source = await svc.create(input, "source-service-create");
  assert.deepEqual(await svc.create(input, "source-service-create"), source);
  await assert.rejects(
    svc.create({ ...input, name: "Changed" }, "source-service-create"),
    { code: "idempotency_conflict" },
  );
  assert.equal((await svc.list("")).items.length, 1);
  assert.equal((await svc.get(source.id)).nodes[0].protocol, "trojan");
  const first = await svc.repo.snapshot(source.snapshot_id, source.id);
  assert(first);
  assert(!first.sealed_nodes.includes("synthetic-trojan-secret"));
  assert.equal(
    JSON.parse(
      await unseal(
        env.DATA_ENCRYPTION_KEY,
        first.sealed_nodes,
        JSON.stringify(["source", source.id, source.snapshot_id]),
      ),
    )[0].password,
    "synthetic-trojan-secret",
  );
  await svc.replace(source.id, 1, [{ ...input.nodes[0], name: "Renamed" }]);
  const renamed = await svc.get(source.id);
  assert.equal(renamed.revision, 2);
  assert.equal(renamed.nodes[0].id, source.nodes[0].id);
  await assert.rejects(svc.replace(source.id, 1, input.nodes), {
    code: "revision_conflict",
  });
  await svc.replace(source.id, 2, [
    { ...input.nodes[0], password: "rotated-synthetic-secret" },
  ]);
  const rotated = await svc.get(source.id);
  assert.equal(rotated.revision, 3);
  assert.notEqual(rotated.nodes[0].id, source.nodes[0].id);
  assert(!JSON.stringify(rotated).includes("secret"));
  const snapshots = env.PG
    ? Number(
        (await env.PG.read((tx) =>
          tx.first<{ n: string }>(
            "SELECT count(*) n FROM source_snapshots WHERE source_id=$1",
            [source.id],
          ),
        ))!.n,
      )
    : Number(
        await env
          .DB!.prepare(
            "SELECT count(*) n FROM source_snapshots WHERE source_id=?",
          )
          .bind(source.id)
          .first("n"),
      );
  assert.equal(snapshots, 3);
  const now = Math.floor(Date.now() / 1000),
    invitation = crypto.randomUUID(),
    invitationHash = await digest(invitation);
  await fixture.invite(invitation, invitationHash, p.id, now);
  const aliceId = await authStore(env).bindGithub(
    {
      state_hash: "state",
      verifier_hash: "verifier",
      invitation_hash: invitationHash,
      bootstrap_member_id: null,
      policy_epoch: auth.policy.github_epoch,
      expires_at: now + 60,
    },
    "source-service-alice",
    "source-alice@example.invalid",
    "Alice",
    now,
  );
  const aliceHash = await digest("source-service-alice-session");
  await authStore(env).issue(
    aliceHash,
    aliceId,
    "github",
    auth.policy.github_epoch,
    0,
    now,
  );
  const alice: Principal = {
    id: aliceId,
    role: "member",
    kind: "session",
    hash: aliceHash,
    created_at: now,
  };
  const reader = new SourceService(env, alice);
  const aliceCredentials = new CredentialService(env, alice);
  const catalogKey = await aliceCredentials.createKey(
    keyCreateSchema.parse({
      name: "Member catalog",

      expires_in_days: 1,
    }),
    "catalog-test-key",
  );
  const catalog = new SourceService(env, {
    ...alice,
    kind: "key",
    key_id: catalogKey.key.id,
    hash: await digest(catalogKey.token),
  });
  const catalogList = () =>
    catalog.list("", p.id, { view: "visible_shared" }, "member_catalog");
  const catalogDetail = () => catalog.get(source.id, "member_catalog");
  assert.deepEqual((await catalogList()).items, []);
  await assert.rejects(catalogDetail, { code: "not_found" });
  await assert.rejects(reader.get(source.id), { code: "not_found" });
  await svc.record(source.id, 3, { ...input.record, notes: "Updated record" });
  assert.equal((await svc.get(source.id)).record.notes, "Updated record");
  const shared = {
    name: "Shared",
    status: "active" as const,
    sharing: {
      visibility: "circle" as const,
      groups: [],
      excluded_member_ids: [] as string[],
    },
  };
  const purposes = [
    { name: "Company infra", hostname: "git.corp.example", tag: "office" },
  ];
  await svc.update(source.id, 4, { ...shared, purposes });
  assert.deepEqual(await catalogDetail(), await reader.get(source.id));
  assert.deepEqual(
    (await catalogList()).items.map((row) => row.id),
    [source.id],
  );
  assert.equal(
    JSON.stringify(await catalogDetail()).includes("rotated-synthetic-secret"),
    false,
  );
  assert.deepEqual((await reader.get(source.id)).purposes, purposes);
  await assert.rejects(svc.update(source.id, 4, { ...shared, purposes: [] }), {
    code: "revision_conflict",
  });
  assert.equal((await reader.get(source.id)).name, "Shared");
  await svc.update(source.id, 5, {
    ...shared,
    sharing: { ...shared.sharing, excluded_member_ids: [alice.id] },
  });
  assert.deepEqual((await catalogList()).items, []);
  await assert.rejects(catalogDetail, { code: "not_found" });
  await assert.rejects(reader.get(source.id), { code: "not_found" });
  const circle = new CircleService(env, p),
    group = await circle.createGroup(
      "Source friends",
      "source-service-group-create",
    );
  await circle.setGroupMembers(group.id, 1, [alice.id]);
  const grouped = {
    ...shared,
    sharing: {
      visibility: "groups" as const,
      groups: [{ id: group.id }],
      excluded_member_ids: [],
    },
  };
  await svc.update(source.id, 6, grouped);
  assert.deepEqual(await catalogDetail(), await reader.get(source.id));
  assert.deepEqual((await reader.get(source.id)).sharing, {
    visibility: "groups", groups: [], excluded_member_ids: [],
  });
  assert.deepEqual((await svc.get(source.id)).sharing, grouped.sharing);
  assert.deepEqual((await reader.get(source.id)).purposes, purposes);
  await circle.setGroupMembers(group.id, 2, []);
  await assert.rejects(catalogDetail, { code: "not_found" });
  await aliceCredentials.revokeKey(catalogKey.key.id);
  await assert.rejects(catalogList);
  await assert.rejects(reader.get(source.id), { code: "not_found" });
  await assert.rejects(
    svc.update(source.id, 7, {
      ...grouped,
      name: "Deleted group",
      sharing: {
        ...grouped.sharing,
        groups: [{ id: crypto.randomUUID() }],
      },
    }),
    { code: "revision_conflict" },
  );
  assert.equal((await svc.get(source.id)).revision, 7);
  const concurrent = await Promise.all(
    [new SourceService(env, p), new SourceService(env, p)].map((service) =>
      service.create(
        { ...input, name: "Concurrent" },
        "source-service-concurrent-create",
      ),
    ),
  );
  assert.deepEqual(concurrent[0], concurrent[1]);
  assert.equal(
    (await svc.list("", undefined, { view: "mine", q: "Concurrent" })).items
      .length,
    1,
  );
  const bulk = sourceCreateSchema.parse({
    name: "RPC-sized source",
    kind: "manual",
    nodes: Array.from({ length: 100 }, (_, i) => ({
      name: `Trojan ${i}`,
      protocol: "trojan",
      server: "synthetic.invalid",
      sni: "synthetic.invalid",
      port: 10000 + i,
      password: "x".repeat(512),
    })),
  });
  const bulkSource = await svc.create(bulk, "source-service-bulk-create");
  const bulkSnapshot = await svc.repo.snapshot(
    bulkSource.snapshot_id,
    bulkSource.id,
  );
  assert(
    bulkSnapshot &&
      new TextEncoder().encode(bulkSnapshot.sealed_nodes).length > 65536,
  );
  assert.equal((await svc.get(bulkSource.id)).nodes.length, 100);
  const keyInput = keyCreateSchema.parse({
    name: "Personal source editor",

    expires_in_days: 1,
  });
  const credentials = new CredentialService(env, p);
  const credential = await credentials.createKey(
    keyInput,
    "source-personal-editor-key",
  );
  const writer: Principal = {
    ...p,
    kind: "key",
    key_id: credential.key.id,
    hash: await digest(credential.token),
  };
  const editor = new SourceService(env, writer);
  const editedNodes = [
    { ...input.nodes[0], password: "member-key-unique-secret" },
  ];
  await editor.replace(bulkSource.id, 1, editedNodes);
  assert.equal((await svc.get(bulkSource.id)).revision, 2);
  await editor.replace(source.id, 7, input.nodes);
  assert.equal((await svc.get(source.id)).revision, 8);
  await assert.rejects(editor.replace(source.id, 7, input.nodes), {
    code: "revision_conflict",
  });
  await credentials.revokeKey(credential.key.id);
  await assert.rejects(editor.replace(bulkSource.id, 2, editedNodes));
  assert.equal((await svc.get(bulkSource.id)).revision, 2);

  const urlInput = sourceCreateSchema.parse({
    name: "Remote Trojan",
    kind: "subscription_url",
    url: "https://upstream.example.invalid/sub?token=synthetic",
    upstream_headers: { Authorization: "Bearer synthetic" },
  });
  const remote = await svc.create(urlInput, "source-url-create");
  assert.equal(remote.nodes.length, 0);
  assert.equal((await svc.get(remote.id)).remote?.sync?.state, "queued");
  let release!: () => void,
    started!: () => void,
    fetches = 0;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  const fetcher = new SourceFetcher(env, async (_url, options) => {
    fetches++;
    assert.equal(
      new Headers(options?.headers).get("Authorization"),
      "Bearer synthetic",
    );
    started();
    await gate;
    return new Response(`
proxies:
  - {name: Remote, type: trojan, server: edge.example.invalid, port: 443, sni: edge.example.invalid, password: remote-secret}
proxy-groups:
  - {name: AI, type: select, proxies: [Remote]}
rules:
  - DOMAIN,ai.example,AI
  - MATCH,AI
`);
  });
  const jobId = remote.remote!.sync!.id;
  const running = SourceService.runSyncJob(env, jobId, fetcher);
  await Promise.race([
    ready,
    running.then(() => {
      throw new Error("Sync finished before fetch");
    }),
  ]);
  assert.equal(await SourceService.runSyncJob(env, jobId, fetcher), false);
  release();
  assert.equal(await running, true);
  assert.equal(await SourceService.runSyncJob(env, jobId, fetcher), false);
  assert.equal(fetches, 1);
  const synced = await svc.get(remote.id);
  assert.equal(synced.revision, 2);
  assert.equal(synced.nodes[0].protocol, "trojan");
  assert.deepEqual(synced.nodes[0].upstream_routes, [
    { hostname: "ai.example", purpose: "ai" },
  ]);
  const preview = () =>
    new RecipePreviewService(env, p).builtin({
      inputs: [
        { source_id: remote.id, required: true, selector: { mode: "all" } },
      ],
    });
  assert.deepEqual((await preview()).rules[0], {
    type: "DOMAIN",
    value: "ai.example",
    policy: { kind: "group", id: "ai" },
  });
  assert.equal(synced.remote?.sync?.state, "succeeded");
  assert(!JSON.stringify(synced).includes("remote-secret"));
  const jobs = sourceSyncStore(env);
  const nextJob = await svc.syncJob(remote.id, 2);
  await svc.repo.enqueue(p, nextJob);
  // A new manual job remains eligible immediately after a successful fetch.
  assert.equal((await svc.get(remote.id)).remote?.sync?.eligible_at ?? null, null);
  async function expireLease() {
    const sql = "UPDATE source_sync_jobs SET lease_until=0 WHERE id=";
    if (env.PG)
      await env.PG.transaction(tx => tx.query(sql+"$1 AND state='running'", [nextJob.id]));
    else
      await env.DB!.prepare(sql+"? AND state='running'").bind(nextJob.id).run();
  }
  const firstLease = await jobs.claim(nextJob.id);
  assert(firstLease);
  await jobs.authorize(p, firstLease);
  assert.equal(await jobs.claim(nextJob.id, true), null);
  await expireLease();
  assert.equal((await svc.get(remote.id)).remote?.sync?.state, "queued");
  const resumedLease = await jobs.claim(nextJob.id);
  assert(resumedLease);
  assert.notEqual(resumedLease.lease_token, firstLease.lease_token);
  assert.equal(resumedLease.attempts, 2);
  await assert.rejects(jobs.validateJob(firstLease));
  await jobs.failJob(firstLease, "source_sync_failed", false);
  await jobs.validateJob(resumedLease);
  await jobs.failJob(resumedLease, "source_sync_failed", false);
  assert.equal((await svc.get(remote.id)).remote?.sync?.state, "failed");
  assert.equal((await svc.get(remote.id)).revision, 2);
  const outdated = await svc.syncJob(remote.id, 2);
  await svc.repo.enqueue(p, outdated);
  await svc.importSettings(remote.id, 2, {
    input_format: "uri",
    upstream_headers: {},
  });
  const settings = await svc.get(remote.id);
  assert.equal(settings.revision, 3);
  assert.deepEqual(settings.remote?.header_names, []);
  assert.equal(settings.remote?.sync?.state, "queued");
  assert.equal(
    await SourceService.runSyncJob(env, outdated.id, fetcher),
    false,
  );
  const refreshedJob = settings.remote!.sync!;
  const noHeaders = new SourceFetcher(env, async (_url, options) => {
    assert.equal(new Headers(options?.headers).get("Authorization"), null);
    return new Response(
      "trojan://remote-secret@edge.example.invalid:443?security=tls&sni=edge.example.invalid#Renamed",
    );
  });
  assert.equal(
    await SourceService.runSyncJob(env, refreshedJob.id, noHeaders),
    true,
  );
  const refreshed = await svc.get(remote.id);
  assert.equal(refreshed.revision, 4);
  assert.equal(refreshed.nodes[0].id, synced.nodes[0].id);
  assert.equal(refreshed.nodes[0].upstream_routes, undefined);
  const refreshedRules = (await preview()).rules;
  assert(!refreshedRules.some(rule => rule.type !== "MATCH" && rule.value === "ai.example"));
  assert(refreshedRules.some(rule => rule.type === "DOMAIN-SUFFIX" && rule.value === "cn" &&
    rule.policy.kind === "builtin" && rule.policy.name === "DIRECT"));
  assert.equal(refreshedRules.at(-1)?.type, "MATCH");
  await svc.update(remote.id, 4, shared);
  assert.equal((await reader.get(remote.id)).nodes.length, 1);
  await svc.update(remote.id, 5, {
    ...shared,
    sharing: { visibility: "private", groups: [], excluded_member_ids: [] },
  });
  await assert.rejects(reader.get(remote.id), { code: "not_found" });
  const syncCredential = await credentials.createKey(
    {
      ...keyInput,
    },
    "source-sync-key-create",
  );
  const syncPrincipal: Principal = {
    ...writer,
    key_id: syncCredential.key.id,
    hash: await digest(syncCredential.token),
  };
  const keyService = new SourceService(env, syncPrincipal);
  const cancelled = await keyService.create(
    sourceCreateSchema.parse({
      ...urlInput,
      url: "https://other.example.invalid/sub",
      name: "Revoked while fetching",
    }),
    "source-revoked-sync",
  );
  const revoking = new SourceFetcher(env, async () => {
    await credentials.revokeKey(syncCredential.key.id);
    return new Response(
      "trojan://cancelled-secret@revoked.example.invalid:443?security=tls#Revoked",
    );
  });
  await assert.rejects(
    SourceService.runSyncJob(env, cancelled.remote!.sync!.id, revoking),
  );
  const afterRevoke = await svc.get(cancelled.id);
  assert.equal(afterRevoke.revision, 1);
  assert.equal(afterRevoke.nodes.length, 0);
  assert.equal(afterRevoke.remote?.sync?.state, "cancelled");
  const history = new SourceHistoryService(env, p);
  const events = (await history.history(remote.id)).items;
  assert(
    events.some(
      (event) => event.kind === "sync" && event.state === "succeeded",
    ),
  );
  assert(
    events.some((event) => event.kind === "sync" && event.state === "failed"),
  );
  assert(
    events.some(
      (event) =>
        event.kind === "operation" &&
        event.action === "source.import_settings_updated",
    ),
  );
  assert.equal(new Set(events.map((event) => event.id)).size, events.length);
  assert(!JSON.stringify(events).includes("synthetic"));
  await assert.rejects(new SourceHistoryService(env, alice).history(remote.id));
  const labels = new SourceNodeMetadataService(env, p);
  const labelSource = await svc.get(remote.id);
  const labelInput = {
    region: null,
    tags: ["owner-tag"],
    blocked_hostnames: ["ai.example"],
  };
  const labelled = await labels.update(
    remote.id,
    labelSource.nodes[0].id,
    labelSource.revision,
    labelInput,
    "source-node-labels-update",
  );
  assert.deepEqual(
    await labels.update(
      remote.id,
      labelSource.nodes[0].id,
      labelSource.revision,
      labelInput,
      "source-node-labels-update",
    ),
    labelled,
  );
  assert.deepEqual((await svc.get(remote.id)).nodes[0].metadata, labelInput);
  assert.deepEqual((await preview()).rules[0], {
    type: "DOMAIN",
    value: "ai.example",
    policy: { kind: "builtin", name: "REJECT" },
  });
  await assert.rejects(
    labels.update(
      remote.id,
      labelSource.nodes[0].id,
      labelSource.revision,
      { region: "JP", tags: [] },
      "source-node-labels-stale",
    ),
    { code: "revision_conflict" },
  );
  await assert.rejects(
    new SourceNodeMetadataService(env, alice).update(
      remote.id,
      labelSource.nodes[0].id,
      labelled.revision,
      labelInput,
      "source-node-labels-denied",
    ),
  );
  const recipes = new RecipeService(env, p);
  const applications = new RecipeApplicationService(env, p);
  const subscriptions = new SubscriptionService(env, p);
  const bundle = (source_alias?: string) => ({
    sdk_version: "1",
    target: "clash-meta",
    payload: {
      kind: "template",
      format: "json",
      source: JSON.stringify({
        schema_version: 1,
        groups: [
          {
            id: "default",
            name: "Standard",
            type: "select",
            members: [{ kind: "nodes", source_alias }],
          },
        ],
        rules: [{ type: "MATCH", policy: { kind: "group", id: "default" } }],
      }),
    },
  });
  const recipe = await recipes.create(
    { name: "Personal template", bundle: bundle() },
    "recipe-application-create",
  );
  const pair = [];
  for (const alias of ["work", "other"]) {
    pair.push(
      await subscriptions.create(
        {
          name: "Applications " + alias,
          target: "clash-meta",
          inputs: [
            {
              source_id: alias === "work" ? bulkSource.id : remote.id,
              source_alias: alias,
              required: true,
              selector: { mode: "all" },
            },
          ],
          template: { recipe_id: recipe.id, version: 1 },
        },
        "recipe-application-" + alias,
      ),
    );
  }
  const rejected = await recipes.append(
    recipe.id,
    1,
    bundle("work"),
    "recipe-application-rejected",
  );
  const rejectedImpact = await applications.preview(
    recipe.id,
    rejected.version,
  );
  assert.equal(rejectedImpact.subscriptions.length, 2);
  await assert.rejects(
    applications.apply(
      recipe.id,
      rejected.version,
      rejectedImpact.impact_token,
    ),
  );
  for (const sub of pair)
    assert.equal((await subscriptions.get(sub.id)).template?.version, 1);
  const accepted = await recipes.append(
    recipe.id,
    2,
    bundle(),
    "recipe-application-accepted",
  );
  const staleImpact = await applications.preview(recipe.id, accepted.version);
  await subscriptions.status(pair[0].id, 1, "paused");
  await assert.rejects(
    applications.apply(recipe.id, accepted.version, staleImpact.impact_token),
    {
      code: "revision_conflict",
    },
  );
  const readyImpact = await applications.preview(recipe.id, accepted.version);
  assert.deepEqual(
    readyImpact.subscriptions.map(({ status }) => status).sort(),
    ["active", "paused"],
  );
  const updates = [];
  for (const { id } of readyImpact.subscriptions) {
    const row = await subscriptions.owned(id);
    updates.push(
      await subscriptions.prepareUpdate(
        row,
        row.revision,
        await subscriptions.validate({
          name: row.name,
          target: row.target,
          inputs: JSON.parse(row.inputs),
          template: { recipe_id: recipe.id, version: accepted.version },
        }),
      ),
    );
  }
  const lastSource = await svc.get(updates.at(-1)!.input.inputs[0].source_id);
  await svc.record(lastSource.id, lastSource.revision, {
    ...lastSource.record,
    notes: "Changed during validation",
  });
  await assert.rejects(
    subscriptions.repo.applyRecipe(
      p,
      {
        recipe_id: recipe.id,
        version: accepted.version,
        kind: "template",
      },
      updates,
    ),
    { code: "revision_conflict" },
  );
  for (const sub of pair)
    assert.equal((await subscriptions.get(sub.id)).template?.version, 1);
  await applications.apply(
    recipe.id,
    accepted.version,
    readyImpact.impact_token,
  );
  for (const sub of pair)
    assert.equal(
      (await subscriptions.get(sub.id)).template?.version,
      accepted.version,
    );
  assert.equal((await subscriptions.get(pair[0].id)).status, "paused");
  assert.deepEqual(
    (await applications.preview(recipe.id, accepted.version)).subscriptions,
    [],
  );

  const special = await svc.create(
    { ...urlInput, name: "Purpose only" },
    "format-purpose-source",
  );
  // H2 with UDP disabled is available to Mihomo only in this format comparison.
  const purposeFetcher = new SourceFetcher(
    env,
    async () =>
      new Response(`
proxies:
  - {name: Special, type: vless, network: h2, udp: false, server: edge.example.invalid, port: 443, uuid: 250a5924-7356-4924-8efb-04ab491b2945, tls: true, servername: edge.example.invalid}
  - {name: HK, type: vless, network: h2, udp: false, server: edge.example.invalid, port: 8443, uuid: 250a5924-7356-4924-8efb-04ab491b2945, tls: true, servername: edge.example.invalid}
proxy-groups:
${Array.from({ length: 16 }, (_, i) => `  - {name: Local ${i}, type: select, proxies: [Special]}`).join("\n")}
  - {name: AI, type: select, include-all-proxies: true, exclude-filter: HK}
rules:
  - DOMAIN,restricted.example,AI
  - MATCH,AI
`),
  );
  assert.equal(
    await SourceService.runSyncJob(
      env,
      special.remote!.sync!.id,
      purposeFetcher,
    ),
    true,
  );
  const mixed = await subscriptions.create(
    {
      name: "Mixed format coverage",
      inputs: [
        { source_id: special.id, required: false, selector: { mode: "all" } },
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    },
    "format-purpose-subscription",
  );
  const link = await subscriptions.link(mixed.id);
  const company = await svc.get(special.id);
  await svc.update(special.id, company.revision, {
    name: company.name,
    status: company.status,
    sharing: company.sharing,
    purposes: [
      { name: "Company Infra", hostname: "office.example" },
      { name: "Company Infra", suffix: "infra.example" },
      { name: "Company Infra", cidr: "10.8.0.0/16" },
    ],
  });
  const download = new SubscriptionDownload(env);
  const mihomo = await download.generate(
    link.token,
    "192.0.2.1",
    undefined,
    "clash-meta",
  );
  const config = parse(mihomo.text);
  const aiGroup = config["proxy-groups"].find(
    (group: { name: string }) => group.name === "G-ai AI candidates",
  );
  const hk = config.proxies.find((proxy: { name: string }) =>
    proxy.name === "HK",
  );
  const hkGroup = config["proxy-groups"].find(
    (group: { name: string }) => group.name === "G-region-HK HK",
  );
  assert.ok(hk && hkGroup?.proxies.includes(hk.name));
  assert.ok(config["proxy-groups"][0].proxies.includes(hkGroup.name));
  assert.deepEqual(aiGroup.proxies, [
    config.proxies.find((proxy: { name: string }) =>
      proxy.name === "Special",
    ).name,
  ]);
  assert.match(mihomo.text, /DOMAIN,restricted\.example,G-ai/);
  assert.match(mihomo.text, /DOMAIN,office\.example,G-[^,\n]+ Company Infra/);
  const checked = await new SubscriptionConfigurationService(env, p).preview(
    mixed.id,
    "surge",
  );
  assert.ok(
    checked.format === "conf" &&
      checked.conf.includes("DOMAIN,restricted.example,REJECT"),
  );
  const surge = await download.generate(
    link.token,
    "192.0.2.1",
    undefined,
    "surge",
  );
  assert.match(surge.text, /DOMAIN,restricted\.example,REJECT/);
  assert.match(surge.text, /DOMAIN,office\.example,REJECT/);
  assert.match(surge.text, /DOMAIN-SUFFIX,infra\.example,REJECT/);
  assert.match(surge.text, /IP-CIDR,10\.8\.0\.0\/16,REJECT,no-resolve/);
  assert.match(surge.text, /FINAL,G-default PalsProxy/);
  assert.deepEqual(surge.source_ids, [source.id]);
  const usage = new SourceUsageService(env, p);
  const count = async (id: string) =>
    (await usage.list(id)).items.find((item) => item.member_id === p.id)
      ?.distribution_count;
  assert.equal(await count(special.id), 1);
  const ordinaryCount = await count(source.id);

  // Race a metadata-only source change against the final delivery authorization.
  const resolvedLink = await download.resolve(link.token);
  const racing = new SubscriptionOutput(env, resolvedLink.p);
  const reserve = racing.admission.reserve.bind(racing.admission);
  racing.admission.reserve = async (...args) => {
    const admission = await reserve(...args);
    const current = await svc.get(special.id);
    await svc.record(current.id, current.revision, {
      ...current.record,
      notes: "New revision",
    });
    return admission;
  };
  await assert.rejects(
    racing.generate(
      resolvedLink.inputs,
      "192.0.2.1",
      true,
      undefined,
      undefined,
      undefined,
      "surge",
    ),
    { code: "revision_conflict" },
  );
  assert.equal(await count(source.id), ordinaryCount);
}
