import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { keyCreateSchema, sourceCreateSchema } from "@palsproxy/contracts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { SourceService } from "../../src/services/sources.ts";
import { SourceContentService } from "../../src/services/source-content.ts";
import { SourceFetcher } from "../../src/adapters/source-fetch.ts";
import { SourceReader } from "../../src/services/source-reader.ts";
import { CredentialService } from "../../src/services/credentials.ts";
import { sourceRefreshStore } from "../../src/repositories/source-refresh-store.ts";
import { sourceSyncStore } from "../../src/repositories/source-sync-store.ts";
import { AppError } from "../../src/services/errors.ts";
import type { Principal } from "../../src/services/principal.ts";

export async function sourceRefreshContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const fixture = await identityDatabase(t, provider),
    { env } = fixture;
  env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  await initialize(
    instanceStore(env),
    {
      siteName: "Refresh",
      ownerName: "Owner",
      ownerEmail: "refresh@example.invalid",
    },
    "refresh-instance-setup",
  );
  const auth = await AuthService.create(env);
  let token = await auth.bootstrap(
    "refresh@example.invalid",
    "refresh-long-password",
    env.SETUP_SECRET!,
  );
  const owner = (await auth.session(token))!;
  let p: Principal = {
    id: owner.id,
    role: "owner",
    kind: "session",
    hash: await digest(token),
    created_at: owner.created_at,
  };
  let svc = new SourceService(env, p);
  const schedules = sourceRefreshStore(env),
    jobs = sourceSyncStore(env);
  const input = sourceCreateSchema.parse({
    name: "Periodic Trojan",
    kind: "subscription_url",
    url: "https://periodic.example.invalid/sub",
    refresh_interval_seconds: 3600,
  });
  const source = await svc.create(input, "periodic-source-create");
  const fetcher = new SourceFetcher(
    env,
    async (url) =>
      new Response(
        `trojan://periodic-${new URL(String(url)).hostname}@node.example.invalid:443?security=tls#Periodic`,
      ),
  );
  assert.equal(
    (await svc.get(source.id)).remote?.refresh?.interval_seconds,
    3600,
  );
  assert.equal(
    await SourceService.runSyncJob(env, source.remote!.sync!.id, fetcher),
    true,
  );
  assert.equal((await schedules.dispatchDue()).queued, 0);
  async function due(id: string) {
    if (env.PG)
      await env.PG.transaction(async (tx) => {
        await tx.query(
          "UPDATE source_refresh_schedules SET next_run_at=0 WHERE source_id=$1 AND status='active'",
          [id],
        );
        await tx.query(
          "UPDATE source_fetch_attempts SET attempted_at=0 WHERE source_id=$1",
          [id],
        );
      });
    else
      await env.DB!.batch([
        env
          .DB!.prepare(
            "UPDATE source_refresh_schedules SET next_run_at=0 WHERE source_id=? AND status='active'",
          )
          .bind(id),
        env
          .DB!.prepare(
            "UPDATE source_fetch_attempts SET attempted_at=0 WHERE source_id=?",
          )
          .bind(id),
      ]);
  }
  async function pending() {
    const list = await jobs.pending();
    assert.equal(list.length, 1);
    return list[0].id;
  }
  await due(source.id);
  const dispatched = await Promise.all([
    schedules.dispatchDue(),
    schedules.dispatchDue(),
  ]);
  assert.equal(
    dispatched.reduce((sum, result) => sum + result.queued, 0),
    1,
  );
  const firstPeriodic = await pending();
  // Creator logout does not revoke a persistent owner delegation.
  await auth.logout(token);
  assert.equal(
    await SourceService.runSyncJob(env, firstPeriodic, fetcher),
    true,
  );
  token = await auth.login("refresh@example.invalid", "refresh-long-password");
  p = {
    ...p,
    hash: await digest(token),
    created_at: (await auth.session(token))!.created_at,
  };
  svc = new SourceService(env, p);
  const refreshed = await svc.get(source.id);
  assert.equal(refreshed.revision, 3);
  assert.equal(refreshed.remote?.refresh?.consecutive_failures, 0);
  assert(
    refreshed.remote!.refresh!.next_run_at! > Math.floor(Date.now() / 1000),
  );
  const priorActor = await schedules.actor(source.id, 1);
  const internal = new SourceContentService(env, priorActor, fetcher);
  assert.equal((await internal.owned(source.id)).id, source.id);
  await due(source.id);
  await schedules.dispatchDue();
  const failureJob = await pending();
  const failure = new SourceFetcher(env, async () => {
    throw new AppError("source_fetch_failed", 503, "Synthetic");
  });
  const failedAt = Math.floor(Date.now() / 1000);
  await assert.rejects(SourceService.runSyncJob(env, failureJob, failure));
  const afterFailure = await svc.get(source.id);
  assert.equal(afterFailure.revision, 3);
  assert.equal(afterFailure.remote?.refresh?.consecutive_failures, 1);
  assert(afterFailure.remote!.refresh!.next_run_at! >= failedAt + 7200);
  await svc.importSettings(source.id, 3, {
    input_format: "auto",
    refresh_interval_seconds: 21600,
  });
  assert.equal(
    (await svc.get(source.id)).remote?.refresh?.interval_seconds,
    21600,
  );
  await assert.rejects(internal.owned(source.id));
  await svc.importSettings(source.id, 4, {
    input_format: "auto",
    refresh_interval_seconds: null,
  });
  assert.equal((await svc.get(source.id)).remote?.refresh?.status, "disabled");
  assert.equal((await schedules.dispatchDue()).queued, 0);
  await svc.importSettings(source.id, 5, {
    input_format: "auto",
    refresh_interval_seconds: 3600,
  });
  const beforeSuspension = await schedules.actor(source.id, 4);
  await fixture.setStatus(p.id, "suspended");
  await fixture.setStatus(p.id, "active");
  await assert.rejects(
    new SourceContentService(env, beforeSuspension).owned(source.id),
  );
  // Restoring membership does not restore the old delegation .
  token = await auth.login("refresh@example.invalid", "refresh-long-password");
  p = {
    ...p,
    hash: await digest(token),
    created_at: (await auth.session(token))!.created_at,
  };
  svc = new SourceService(env, p);
  assert.equal((await svc.get(source.id)).remote?.refresh?.status, "blocked");
  const credentials = new CredentialService(env, p);
  const keyInput = keyCreateSchema.parse({
    name: "Refresh writer",
    scopes: ["sources:write"],
    resource_policy: {
      sources: { existing_ids: [], allow_create: true },
      groups: { existing_ids: [], allow_create: false },
      members: { existing_ids: [] },
    },
    expires_in_days: 1,
  });
  const credential = await credentials.createKey(
    keyInput,
    "periodic-key-create",
  );
  const key: Principal = {
    ...p,
    kind: "key",
    key_id: credential.key.id,
    hash: await digest(credential.token),
    scopes: keyInput.scopes,
    policy: keyInput.resource_policy,
  };
  const keyed = await new SourceService(env, key).create(
    sourceCreateSchema.parse({
      ...input,
      name: "Key periodic",
      url: "https://key-periodic.example.invalid/sub",
    }),
    "periodic-key-source",
  );
  assert.equal(
    await SourceService.runSyncJob(env, keyed.remote!.sync!.id, fetcher),
    true,
  );
  assert.equal((await svc.get(keyed.id)).remote?.refresh?.authorization, "key");
  await due(keyed.id);
  await schedules.dispatchDue();
  const mergeJob = await pending();
  const ungrantedMerge = new SourceFetcher(
    env,
    async () =>
      new Response(
        "trojan://periodic-periodic.example.invalid@node.example.invalid:443?security=tls#CannotMerge",
      ),
  );
  await assert.rejects(SourceService.runSyncJob(env, mergeJob, ungrantedMerge));
  assert.equal((await svc.get(keyed.id)).revision, 2);
  assert.equal((await svc.get(keyed.id)).remote?.refresh?.status, "blocked");
  key.policy = {
    ...keyInput.resource_policy,
    sources: { ...keyInput.resource_policy.sources, existing_ids: [keyed.id] },
  };
  await new SourceService(env, key).importSettings(keyed.id, 2, {
    input_format: "auto",
    refresh_interval_seconds: 3600,
  });
  await due(keyed.id);
  await schedules.dispatchDue();
  const keyJob = await pending();
  const revoking = new SourceFetcher(env, async () => {
    await credentials.revokeKey(credential.key.id);
    return new Response(
      "trojan://revoked@node.example.invalid:443?security=tls#Revoked",
    );
  });
  await assert.rejects(SourceService.runSyncJob(env, keyJob, revoking));
  const revoked = await svc.get(keyed.id);
  assert.equal(revoked.revision, 3);
  assert.equal(revoked.remote?.refresh?.status, "blocked");
  assert.equal(revoked.remote?.sync?.state, "cancelled");
  assert.equal((await schedules.dispatchDue()).queued, 0);
  await assert.rejects(schedules.actor(keyed.id, 1));
  // A refresh actor is never an ordinary source directory principal.
  await assert.rejects(new SourceReader(env, beforeSuspension).get(keyed.id));
  if (provider === "supabase_rpc") {
    const { sourceRefreshRuntime } =
      await import("./source-refresh-runtime.ts");
    const runtimeSource = await svc.create(
      sourceCreateSchema.parse({
        ...input,
        name: "Runtime refresh",
        url: "https://runtime-periodic.example.invalid/sub",
      }),
      "periodic-runtime-source",
    );
    const runtime = await sourceRefreshRuntime(t, env);
    await runtime.run();
    assert.equal((await svc.get(runtimeSource.id)).revision, 2);
    await due(runtimeSource.id);
    await runtime.run();
    assert.equal((await svc.get(runtimeSource.id)).revision, 3);
    runtime.verify();
  }
}
