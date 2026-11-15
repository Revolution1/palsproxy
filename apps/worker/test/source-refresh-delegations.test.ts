import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { digest } from "../src/services/setup.ts";
import { SourceRefreshScheduleRepository } from "../src/repositories/source-refresh-schedules.ts";
import { scheduled } from "../src/scheduled.ts";

test("refresh delegation storage defaults existing sources to manual and invalidates member grants permanently on suspension", async (t) => {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Scheduled fixture",
      kind: "subscription_url",
      url: "https://example.invalid/sub",
    })
  ).json();
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) n FROM source_refresh_schedules")
      .first("n"),
    0,
  );
  await f.db
    .prepare(
      "INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,next_run_at,updated_at) VALUES(?,?,0,3600,'active',9999999999,0)",
    )
    .bind(source.id, f.ids.alice)
    .run();
  await f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(f.ids.alice)
    .run();
  const row = await f.db
    .prepare("SELECT * FROM source_refresh_schedules WHERE source_id=?")
    .bind(source.id)
    .first<any>();
  assert.equal(row.status, "blocked");
  assert.equal(row.next_run_at, null);
  assert.equal(row.generation, 2);
  assert.equal(
    await f.db
      .prepare("SELECT source_refresh_epoch FROM members WHERE id=?")
      .bind(f.ids.alice)
      .first("source_refresh_epoch"),
    1,
  );
  await f.db
    .prepare("UPDATE members SET status='active' WHERE id=?")
    .bind(f.ids.alice)
    .run();
  assert.equal(
    await f.db
      .prepare("SELECT status FROM source_refresh_schedules WHERE source_id=?")
      .bind(source.id)
      .first("status"),
    "blocked",
  );
});

test("key scope removal blocks only its delegated sources and restoring scope cannot revive the prior generation", async (t) => {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Key scheduled fixture",
      kind: "subscription_url",
      url: "https://example.invalid/key-sub",
    })
  ).json();
  const key = await f.createKey("alice", ["sources:write"], {
    ...f.policy,
    sources: { existing_ids: [source.id], allow_create: false },
  });
  await f.db
    .prepare(
      "INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,delegate_key_id,delegate_key_hash,next_run_at,updated_at) VALUES(?,?,0,3600,'active',?,?,9999999999,0)",
    )
    .bind(source.id, f.ids.alice, key.key.id, await digest(key.token))
    .run();
  await f.db
    .prepare("UPDATE api_keys SET scopes='[]' WHERE id=?")
    .bind(key.key.id)
    .run();
  await f.db
    .prepare("UPDATE api_keys SET scopes='[\"sources:write\"]' WHERE id=?")
    .bind(key.key.id)
    .run();
  const row = await f.db
    .prepare(
      "SELECT status,generation,next_run_at,blocked_reason FROM source_refresh_schedules WHERE source_id=?",
    )
    .bind(source.id)
    .first<any>();
  assert.deepEqual(row, {
    status: "blocked",
    generation: 2,
    next_run_at: null,
    blocked_reason: "delegation_invalid",
  });
});

test("scheduled authorization checks observe natural key expiry and retain valid paused-source delegation", async (t) => {
  const f = await circleFixture(t);
  const make = async (name: string) =>
    (
      await (
        await f.request("/sources", "alice", "POST", {
          name,
          kind: "subscription_url",
          url: "https://example.invalid/" + name,
        })
      ).json()
    ).id as string;
  const keyed = await make("keyed"),
    paused = await make("paused");
  const key = await f.createKey("alice", ["sources:write"], {
    ...f.policy,
    sources: { existing_ids: [keyed], allow_create: false },
  });
  const expiry = await f.db
    .prepare("SELECT expires_at FROM api_keys WHERE id=?")
    .bind(key.key.id)
    .first<number>("expires_at");
  await f.db
    .prepare(
      "INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,delegate_key_id,delegate_key_hash,next_run_at,updated_at) VALUES(?,?,0,3600,'active',?,?,9999999999,0)",
    )
    .bind(keyed, f.ids.alice, key.key.id, await digest(key.token))
    .run();
  await f.db
    .prepare(
      "INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,next_run_at,updated_at) VALUES(?,?,0,3600,'active',NULL,0)",
    )
    .bind(paused, f.ids.alice)
    .run();
  await f.db
    .prepare("UPDATE sources SET refresh_paused=1 WHERE id=?")
    .bind(paused)
    .run();
  const repository = new SourceRefreshScheduleRepository(f.env.DB);
  assert.deepEqual(await repository.invalidateExpired(expiry! - 1), {
    invalidated: 0,
  });
  assert.deepEqual(await repository.invalidateExpired(expiry!), {
    invalidated: 1,
  });
  assert.deepEqual(await repository.invalidateExpired(expiry! + 1), {
    invalidated: 0,
  });
  assert.equal(
    await f.db
      .prepare("SELECT status FROM source_refresh_schedules WHERE source_id=?")
      .bind(paused)
      .first("status"),
    "active",
  );
  assert.equal(
    await f.db
      .prepare(
        "SELECT generation FROM source_refresh_schedules WHERE source_id=?",
      )
      .bind(keyed)
      .first("generation"),
    2,
  );
  await f.db
    .prepare("UPDATE sources SET deleted_at='2026-11-03T00:00:00Z' WHERE id=?")
    .bind(paused)
    .run();
  assert.deepEqual(await repository.invalidateExpired(expiry! + 2), {
    invalidated: 1,
  });
  assert.equal(
    await f.db
      .prepare(
        "SELECT blocked_reason FROM source_refresh_schedules WHERE source_id=?",
      )
      .bind(paused)
      .first("blocked_reason"),
    "source_unavailable",
  );
});

test("the scheduled entry honors the configured invalidation batch", async (t) => {
  const f = await circleFixture(t);
  f.env.DATABASE_LIMITS_JSON = JSON.stringify({ background_batch_size: 1 });
  for (let i = 0; i < 2; i++) {
    const response = await f.request("/sources", "alice", "POST", {
      name: `Entry fixture ${i}`,
      kind: "subscription_url",
      url: `https://example.invalid/entry/${i}`,
    });
    assert.equal(response.status, 201);
    const source = await response.json();
    await f.db
      .prepare(
        "INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,next_run_at,updated_at) VALUES(?,?,0,3600,'active',9999999999,0)",
      )
      .bind(source.id, f.ids.alice)
      .run();
  }
  // This test exercises invalidation, not network fetches from initial jobs.
  await f.db
    .prepare(
      "UPDATE source_sync_jobs SET state='cancelled' WHERE state='queued'",
    )
    .run();
  await f.db
    .prepare("UPDATE members SET source_refresh_epoch=1 WHERE id=?")
    .bind(f.ids.alice)
    .run();
  for (const expected of [1, 2]) {
    await scheduled({ scheduledTime: 0, cron: "4-59/5 * * * *" } as any, f.env);
    assert.equal(
      await f.db
        .prepare(
          "SELECT COUNT(*) FROM source_refresh_schedules WHERE status='blocked' AND blocked_reason='owner_inactive' AND next_run_at IS NULL",
        )
        .first("COUNT(*)"),
      expected,
    );
  }
});

test("refresh execution authority is source-bound and its transaction guard rejects stale versions atomically", async (t) => {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Execution authority",
      kind: "subscription_url",
      url: "https://example.invalid/authority",
    })
  ).json();
  await f.db
    .prepare(
      "INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,next_run_at,updated_at) VALUES(?,?,0,3600,'active',9999999999,0)",
    )
    .bind(source.id, f.ids.alice)
    .run();
  const repository = new SourceRefreshScheduleRepository(f.env.DB);
  const now = Math.floor(Date.now() / 1000);
  const authority = await repository.authority(source.id, 1, now);
  assert.ok(authority);
  assert.equal(authority.kind, "source_refresh");
  assert.equal(authority.owner_id, f.ids.alice);
  assert.equal(await repository.authority(source.id, 2, now), null);
  assert.equal(await repository.authority("other-source", 1, now), null);
  await f.db.batch(repository.authorityGuard(authority, now));
  await f.db
    .prepare("UPDATE sources SET revision=revision+1 WHERE id=?")
    .bind(source.id)
    .run();
  await assert.rejects(
    f.db.batch([
      f.db
        .prepare("UPDATE sources SET name='must roll back' WHERE id=?")
        .bind(source.id),
      ...repository.authorityGuard(authority, now),
    ]),
  );
  assert.equal(
    await f.db
      .prepare("SELECT name FROM sources WHERE id=?")
      .bind(source.id)
      .first("name"),
    "Execution authority",
  );
  await f.db
    .prepare("UPDATE sources SET refresh_paused=1 WHERE id=?")
    .bind(source.id)
    .run();
  assert.equal(await repository.authority(source.id, 1, now), null);
  await f.db
    .prepare("UPDATE sources SET refresh_paused=0,status='archived' WHERE id=?")
    .bind(source.id)
    .run();
  assert.equal(await repository.authority(source.id, 1, now), null);
});

test("key-backed refresh authority rechecks natural expiry without waiting for cleanup", async (t) => {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Execution key",
      kind: "subscription_url",
      url: "https://example.invalid/authority-key",
    })
  ).json();
  const key = await f.createKey("alice", ["sources:write"], {
    ...f.policy,
    sources: { existing_ids: [source.id], allow_create: false },
  });
  const expiry = (await f.db
    .prepare("SELECT expires_at FROM api_keys WHERE id=?")
    .bind(key.key.id)
    .first<number>("expires_at"))!;
  await f.db
    .prepare(
      "INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,delegate_key_id,delegate_key_hash,next_run_at,updated_at) VALUES(?,?,0,3600,'active',?,?,9999999999,0)",
    )
    .bind(source.id, f.ids.alice, key.key.id, await digest(key.token))
    .run();
  const repository = new SourceRefreshScheduleRepository(f.env.DB);
  const authority = await repository.authority(source.id, 1, expiry - 1);
  assert.ok(authority);
  await f.db.batch(repository.authorityGuard(authority, expiry - 1));
  assert.equal(await repository.authority(source.id, 1, expiry), null);
  await assert.rejects(
    f.db.batch(repository.authorityGuard(authority, expiry)),
  );
  assert.equal(
    await f.db
      .prepare("SELECT status FROM source_refresh_schedules WHERE source_id=?")
      .bind(source.id)
      .first("status"),
    "active",
  );
});
