import { SourceNodeMetadataService } from "../../src/services/source-node-metadata.ts";
import { SourceHistoryService } from "../../src/services/source-history.ts";
import { sourceSyncStore } from "../../src/repositories/source-sync-store.ts";
import { SourceFetcher } from "../../src/adapters/source-fetch.ts";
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
  await svc.update(source.id, 4, shared);
  assert.equal((await reader.get(source.id)).name, "Shared");
  await svc.update(source.id, 5, {
    ...shared,
    sharing: { ...shared.sharing, excluded_member_ids: [alice.id] },
  });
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
      groups: [{ id: group.id, revision: 2, member_ids: [alice.id] }],
      excluded_member_ids: [],
    },
  };
  await svc.update(source.id, 6, grouped);
  assert.equal((await reader.get(source.id)).sharing.visibility, "groups");
  await circle.setGroupMembers(group.id, 2, []);
  await assert.rejects(reader.get(source.id), { code: "not_found" });
  await assert.rejects(
    svc.update(source.id, 7, {
      ...grouped,
      name: "Stale group",
      sharing: {
        ...grouped.sharing,
        groups: [
          { ...grouped.sharing.groups[0], member_ids: [alice.id, p.id] },
        ],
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
    name: "Write-only source editor",
    scopes: ["sources:write"],
    resource_policy: {
      sources: { existing_ids: [bulkSource.id], allow_create: false },
      groups: { existing_ids: [], allow_create: false },
      members: { existing_ids: [] },
    },
    expires_in_days: 1,
  });
  const credentials = new CredentialService(env, p);
  const credential = await credentials.createKey(
    keyInput,
    "source-write-only-key",
  );
  const writer: Principal = {
    ...p,
    kind: "key",
    key_id: credential.key.id,
    hash: await digest(credential.token),
    scopes: keyInput.scopes,
    policy: keyInput.resource_policy,
  };
  const editor = new SourceService(env, writer);
  const editedNodes = [
    { ...input.nodes[0], password: "write-only-unique-secret" },
  ];
  await editor.replace(bulkSource.id, 1, editedNodes);
  assert.equal((await svc.get(bulkSource.id)).revision, 2);
  await assert.rejects(editor.replace(source.id, 7, input.nodes), {
    code: "forbidden",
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
    return new Response(
      "trojan://remote-secret@edge.example.invalid:443?security=tls&sni=edge.example.invalid#Remote",
    );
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
  assert.equal(synced.remote?.sync?.state, "succeeded");
  assert(!JSON.stringify(synced).includes("remote-secret"));
  const jobs = sourceSyncStore(env);
  const nextJob = await svc.syncJob(remote.id, 2);
  await svc.repo.enqueue(p, nextJob);
  assert.equal(await jobs.claim(nextJob.id), null);
  async function expireFetchAndLease() {
    if (env.PG)
      await env.PG.transaction(async (tx) => {
        await tx.query(
          "UPDATE source_fetch_attempts SET attempted_at=0 WHERE source_id=$1",
          [remote.id],
        );
        await tx.query(
          "UPDATE source_sync_jobs SET lease_until=0 WHERE id=$1 AND state='running'",
          [nextJob.id],
        );
      });
    else
      await env.DB!.batch([
        env
          .DB!.prepare(
            "UPDATE source_fetch_attempts SET attempted_at=0 WHERE source_id=?",
          )
          .bind(remote.id),
        env
          .DB!.prepare(
            "UPDATE source_sync_jobs SET lease_until=0 WHERE id=? AND state='running'",
          )
          .bind(nextJob.id),
      ]);
  }
  await expireFetchAndLease();
  const firstLease = await jobs.claim(nextJob.id);
  assert(firstLease);
  await jobs.authorize(p, firstLease);
  await expireFetchAndLease();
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
  assert.equal(settings.remote?.sync?.state, "cancelled");
  assert.equal(
    await SourceService.runSyncJob(env, outdated.id, fetcher),
    false,
  );
  const refreshedJob = await svc.syncJob(remote.id, 3);
  await svc.repo.enqueue(p, refreshedJob);
  await expireFetchAndLease();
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
      resource_policy: {
        ...keyInput.resource_policy,
        sources: { existing_ids: [], allow_create: true },
      },
    },
    "source-sync-key-create",
  );
  const syncPrincipal: Principal = {
    ...writer,
    key_id: syncCredential.key.id,
    hash: await digest(syncCredential.token),
    policy: {
      ...keyInput.resource_policy,
      sources: { existing_ids: [], allow_create: true },
    },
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
  const labelInput = { region: null, tags: ["owner-tag"] };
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
}
