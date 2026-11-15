import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { sourceCreateSchema } from "@palsproxy/contracts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { SourceService } from "../../src/services/sources.ts";
import { sourceRefreshStore } from "../../src/repositories/source-refresh-store.ts";
import type { Principal } from "../../src/services/principal.ts";

export async function sourceRefreshBatchContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const { env } = await identityDatabase(t, provider);
  env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  await initialize(
    instanceStore(env),
    {
      siteName: "Batch",
      ownerName: "Owner",
      ownerEmail: "batch@example.invalid",
    },
    "refresh-batch-setup",
  );
  const auth = await AuthService.create(env);
  const token = await auth.bootstrap(
    "batch@example.invalid",
    "batch-long-password",
    env.SETUP_SECRET!,
  );
  const owner = (await auth.session(token))!;
  const p: Principal = {
    id: owner.id,
    role: "owner",
    kind: "session",
    hash: await digest(token),
    created_at: owner.created_at,
  };
  const service = new SourceService(env, p);
  const sources: Awaited<ReturnType<SourceService["create"]>>[] = [];
  for (let i = 0; i < 3; i++)
    sources.push(
      await service.create(
        sourceCreateSchema.parse({
          name: `Batch ${i}`,
          kind: "subscription_url",
          url: `https://batch${i}.example.invalid/sub`,
          refresh_interval_seconds: 3600,
        }),
        `refresh-batch-source-${i}`,
      ),
    );
  // Simulate two expired persistent authorities without invoking eager revocation triggers.
  if (env.PG)
    await env.PG.transaction((tx) =>
      tx.query(
        "UPDATE source_refresh_schedules SET owner_epoch=owner_epoch+1 WHERE source_id IN ($1,$2)",
        [sources[0].id, sources[1].id],
      ),
    );
  else
    await env
      .DB!.prepare(
        "UPDATE source_refresh_schedules SET owner_epoch=owner_epoch+1 WHERE source_id IN (?,?)",
      )
      .bind(sources[0].id, sources[1].id)
      .run();
  const schedules = sourceRefreshStore(env),
    now = Math.floor(Date.now() / 1000);
  for (const limit of [0, -1, 257, 1.5, NaN])
    await assert.rejects(
      async () => schedules.invalidateExpired(now, limit),
      /invalid schedule limit/,
    );
  assert.deepEqual(await schedules.invalidateExpired(now, 1), {
    invalidated: 1,
  });
  assert.deepEqual(await schedules.invalidateExpired(now, 1), {
    invalidated: 1,
  });
  assert.deepEqual(await schedules.invalidateExpired(now, 1), {
    invalidated: 0,
  });
  for (const source of sources.slice(0, 2)) {
    const refresh = (await service.get(source.id)).remote!.refresh!;
    assert.equal(refresh.status, "blocked");
    assert.equal(refresh.blocked_reason, "owner_inactive");
  }
  assert.equal(
    (await service.get(sources[2].id)).remote!.refresh!.status,
    "active",
  );
}
