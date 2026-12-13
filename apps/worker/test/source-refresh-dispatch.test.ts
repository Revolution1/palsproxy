import {
  afterSourceInterval,
  runSyncAfterInterval,
} from "./fixtures/source-interval.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { sourceSchema } from "@palsproxy/contracts";
import { circleFixture } from "./fixtures/circle.ts";
import { SourceRefreshScheduleRepository } from "../src/repositories/source-refresh-schedules.ts";
import { SourceSyncRepository } from "../src/repositories/source-sync.ts";
import { SourceService } from "../src/services/sources.ts";
import { SourceFetcher } from "../src/adapters/source-fetch.ts";
import { nowSeconds } from "../src/services/auth.ts";
import { scheduled } from "../src/scheduled.ts";

type Fixture = Awaited<ReturnType<typeof circleFixture>>;
const uri =
  "ss://" + btoa("aes-128-gcm:fixture") + "@edge.example.invalid:443#Node";
function fetcher(f: Fixture, content = uri) {
  const adapter = new SourceFetcher(f.env);
  adapter.fetch = async () => content;
  return adapter;
}
async function prepare(f: Fixture) {
  const source = sourceSchema.parse(
    await (
      await f.request("/sources", "alice", "POST", {
        name: "Periodic fixture",
        kind: "subscription_url",
        refresh_interval_seconds: null,
        url: "https://example.invalid/sub/" + crypto.randomUUID(),
      })
    ).json(),
  );
  await runSyncAfterInterval(f.env, source.remote!.sync!.id, fetcher(f));
  await f.db
    .prepare(
      "INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,next_run_at,updated_at) VALUES(?,?,0,3600,'active',0,0)",
    )
    .bind(source.id, f.ids.alice)
    .run();
  await afterSourceInterval(f.env, source.id);
  return source.id;
}
async function schedule(f: Fixture, id: string) {
  return (await f.db
    .prepare("SELECT * FROM source_refresh_schedules WHERE source_id=?")
    .bind(id)
    .first())!;
}
async function task(f: Fixture, id: string) {
  await afterSourceInterval(f.env, id);
  return (await f.db
    .prepare(
      "SELECT id FROM source_sync_jobs WHERE source_id=? AND state='queued'",
    )
    .bind(id)
    .first<string>("id"))!;
}

test("concurrent due dispatch queues one credential-free task and successful completion advances the schedule", async (t) => {
  const f = await circleFixture(t),
    id = await prepare(f);
  const repo = new SourceRefreshScheduleRepository(f.env.DB);
  const results = await Promise.all([repo.dispatchDue(), repo.dispatchDue()]);
  assert.equal(
    results.reduce((sum, result) => sum + result.queued, 0),
    1,
  );
  const job = await task(f, id);
  const saved = await f.db
    .prepare(
      "SELECT authorization_sealed,refresh_generation FROM source_sync_jobs WHERE id=?",
    )
    .bind(job)
    .first();
  assert.deepEqual(saved, {
    authorization_sealed: null,
    refresh_generation: 1,
  });
  assert.deepEqual(await repo.dispatchDue(), { queued: 0 });
  const before = nowSeconds();
  await runSyncAfterInterval(f.env, job, fetcher(f));
  const audit = await (
    await f.request("/admin/audit?resource_id=" + id, "owner")
  ).json();
  const replacement = audit.items.find(
    (event: any) =>
      event.action === "source.nodes_replaced" && event.task_id === job,
  );
  assert.ok(replacement);
  assert.equal(
    replacement.resource_revision,
    await f.db
      .prepare("SELECT revision FROM sources WHERE id=?")
      .bind(id)
      .first("revision"),
  );
  assert.equal(replacement.request_id, null);
  assert.equal(audit.items.find((event: any) => event.id === job).task_id, job);
  const eventCount = audit.items.length;
  assert.equal(await SourceService.runSyncJob(f.env, job, fetcher(f)), false);
  assert.equal(
    (await (await f.request("/admin/audit?resource_id=" + id, "owner")).json())
      .items.length,
    eventCount,
  );
  const state = await schedule(f, id);
  assert.equal(state.consecutive_failures, 0);
  assert.ok(Number(state.next_run_at) >= before + 3600);
  assert.ok(Number(state.next_run_at) <= nowSeconds() + 3600);
  assert.ok(Number(state.last_attempt_at) >= before - 5);
  assert.deepEqual(await repo.dispatchDue(), { queued: 0 });
});

test("periodic failure preserves nodes, backs off with a cap, and success resets the counter", async (t) => {
  const f = await circleFixture(t),
    id = await prepare(f);
  const repo = new SourceRefreshScheduleRepository(f.env.DB);
  const snapshot = await f.db
    .prepare("SELECT snapshot_id FROM sources WHERE id=?")
    .bind(id)
    .first("snapshot_id");
  for (const prior of [0, 1, 16]) {
    await f.db
      .prepare(
        "UPDATE source_refresh_schedules SET next_run_at=0,consecutive_failures=? WHERE source_id=?",
      )
      .bind(prior, id)
      .run();
    assert.deepEqual(await repo.dispatchDue(), { queued: 1 });
    const before = nowSeconds();
    await assert.rejects(
      runSyncAfterInterval(
        f.env,
        await task(f, id),
        fetcher(f, "invalid subscription"),
      ),
    );
    const state = await schedule(f, id);
    assert.equal(state.consecutive_failures, Math.min(prior + 1, 16));
    const delay = Math.min(3600 * 2 ** (prior + 1), 86400);
    assert.ok(Number(state.next_run_at) >= before + delay);
    assert.ok(Number(state.next_run_at) <= nowSeconds() + delay);
    assert.equal(
      await f.db
        .prepare("SELECT snapshot_id FROM sources WHERE id=?")
        .bind(id)
        .first("snapshot_id"),
      snapshot,
    );
  }
  await f.db
    .prepare(
      "UPDATE source_refresh_schedules SET next_run_at=0 WHERE source_id=?",
    )
    .bind(id)
    .run();
  await repo.dispatchDue();
  await runSyncAfterInterval(f.env, await task(f, id), fetcher(f));
  assert.equal((await schedule(f, id)).consecutive_failures, 0);
});

test("dispatch respects future, paused and archived sources and a manual active task", async (t) => {
  const f = await circleFixture(t),
    repo = new SourceRefreshScheduleRepository(f.env.DB);
  const future = await prepare(f),
    paused = await prepare(f),
    archived = await prepare(f),
    manual = await prepare(f);
  await f.db
    .prepare(
      "UPDATE source_refresh_schedules SET next_run_at=? WHERE source_id=?",
    )
    .bind(nowSeconds() + 1000, future)
    .run();
  await f.db
    .prepare("UPDATE sources SET refresh_paused=1 WHERE id=?")
    .bind(paused)
    .run();
  await f.db
    .prepare("UPDATE sources SET status='archived' WHERE id=?")
    .bind(archived)
    .run();
  await f.db
    .prepare(
      "INSERT INTO source_sync_jobs(id,source_id,expected_revision,state,created_at) SELECT ?,id,revision,'queued',? FROM sources WHERE id=?",
    )
    .bind(crypto.randomUUID(), nowSeconds(), manual)
    .run();
  assert.deepEqual(await repo.dispatchDue(), { queued: 0 });
});

test("stale leases and generations cannot advance or reset the current schedule", async (t) => {
  const f = await circleFixture(t),
    id = await prepare(f);
  const repo = new SourceRefreshScheduleRepository(f.env.DB),
    jobs = new SourceSyncRepository(f.env.DB);
  await repo.dispatchDue();
  const job = (await jobs.claim(await task(f, id)))!;
  await f.db
    .prepare("UPDATE source_sync_jobs SET lease_until=0 WHERE id=?")
    .bind(job.id)
    .run();
  const before = await schedule(f, id);
  await jobs.failJob(job, "source_sync_failed", false);
  assert.deepEqual(await schedule(f, id), before);
  await afterSourceInterval(f.env, id);
  const recovered = (await jobs.claim(job.id))!;
  await f.db
    .prepare(
      "UPDATE source_refresh_schedules SET generation=2,next_run_at=9999999999 WHERE source_id=?",
    )
    .bind(id)
    .run();
  const changed = await schedule(f, id);
  await jobs.failJob(recovered, "revision_conflict", true);
  assert.deepEqual(await schedule(f, id), changed);
});

test("the scheduled entry dispatches a due source and records bounded retry after an unavailable fetcher", async (t) => {
  const f = await circleFixture(t),
    id = await prepare(f);
  await scheduled({ scheduledTime: 0, cron: "4-59/5 * * * *" } as any, f.env);
  const state = await schedule(f, id);
  assert.equal(state.consecutive_failures, 1);
  assert.ok(Number(state.next_run_at) > nowSeconds());
  assert.equal(
    await f.db
      .prepare(
        "SELECT COUNT(*) n FROM source_sync_jobs WHERE source_id=? AND refresh_generation=1 AND state='failed'",
      )
      .bind(id)
      .first("n"),
    1,
  );
});

test("each dispatch is bounded to ten due sources and later dispatch retains the remainder", async (t) => {
  const f = await circleFixture(t),
    repo = new SourceRefreshScheduleRepository(f.env.DB);
  for (let index = 0; index < 11; index++) await prepare(f);
  assert.deepEqual(await repo.dispatchDue(), { queued: 10 });
  assert.deepEqual(await repo.dispatchDue(), { queued: 1 });
  assert.deepEqual(await repo.dispatchDue(), { queued: 0 });
  assert.equal(
    await f.db
      .prepare(
        "SELECT COUNT(*) n FROM source_sync_jobs WHERE state='queued' AND refresh_generation=1",
      )
      .first("n"),
    11,
  );
});

async function lifecycle(f: Fixture, id: string, action: string) {
  const preview = await (
    await f.request(`/sources/${id}/impact`, "alice")
  ).json();
  const response = await f.request(
    `/sources/${id}/lifecycle`,
    "alice",
    "PUT",
    {
      action,
      impact_token: preview.impact_token,
    },
    { "If-Match": `"${preview.revision}"` },
  );
  assert.equal(response.status, 200, await response.clone().text());
}

test("public lifecycle operations suspend, restart and revoke the periodic schedule atomically", async (t) => {
  const f = await circleFixture(t),
    id = await prepare(f),
    repo = new SourceRefreshScheduleRepository(f.env.DB);
  await repo.dispatchDue();
  const queued = await task(f, id);
  await lifecycle(f, id, "pause_refresh");
  assert.equal((await schedule(f, id)).next_run_at, null);
  assert.equal((await schedule(f, id)).interval_seconds, 3600);
  assert.equal(
    await f.db
      .prepare("SELECT state FROM source_sync_jobs WHERE id=?")
      .bind(queued)
      .first("state"),
    "cancelled",
  );
  await lifecycle(f, id, "archive");
  await lifecycle(f, id, "restore");
  assert.equal((await schedule(f, id)).next_run_at, null);
  const before = nowSeconds();
  await lifecycle(f, id, "resume_refresh");
  const resumed = await schedule(f, id);
  assert.ok(Number(resumed.next_run_at) >= before + 3600);
  assert.ok(Number(resumed.next_run_at) <= nowSeconds() + 3600);
  await lifecycle(f, id, "pause_distribution");
  assert.equal((await schedule(f, id)).next_run_at, resumed.next_run_at);
  await lifecycle(f, id, "delete");
  const deleted = await schedule(f, id);
  assert.equal(deleted.status, "disabled");
  assert.equal(deleted.next_run_at, null);
  assert.equal(deleted.generation, Number(resumed.generation) + 1);
});

test("import settings restart the interval, cancel pending work and retain a blocked delegation", async (t) => {
  const f = await circleFixture(t),
    id = await prepare(f),
    repo = new SourceRefreshScheduleRepository(f.env.DB);
  await repo.dispatchDue();
  const queued = await task(f, id);
  await f.db
    .prepare(
      "UPDATE source_refresh_schedules SET consecutive_failures=4 WHERE source_id=?",
    )
    .bind(id)
    .run();
  async function settings() {
    const source = sourceSchema.parse(
      await (await f.request(`/sources/${id}`, "alice")).json(),
    );
    const response = await f.request(
      `/sources/${id}/import-settings`,
      "alice",
      "PUT",
      { input_format: "uri" },
      { "If-Match": `"${source.revision}"` },
    );
    assert.equal(response.status, 200, await response.clone().text());
  }
  const before = nowSeconds();
  await settings();
  const changed = await schedule(f, id);
  assert.ok(Number(changed.next_run_at) >= before + 3600);
  assert.equal(changed.consecutive_failures, 0);
  assert.equal(
    await f.db
      .prepare("SELECT state FROM source_sync_jobs WHERE id=?")
      .bind(queued)
      .first("state"),
    "cancelled",
  );
  await f.db
    .prepare(
      "UPDATE source_refresh_schedules SET status='blocked',next_run_at=NULL,generation=2,blocked_reason='delegation_invalid' WHERE source_id=?",
    )
    .bind(id)
    .run();
  const blocked = await schedule(f, id);
  await settings();
  assert.deepEqual(await schedule(f, id), blocked);
  await lifecycle(f, id, "pause_refresh");
  await lifecycle(f, id, "resume_refresh");
  assert.deepEqual(await schedule(f, id), blocked);
});
