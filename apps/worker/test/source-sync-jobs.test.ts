import {runSyncAfterInterval,requestAfterSourceInterval} from "./fixtures/source-interval.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { SourceService } from "../src/services/sources.ts";
import { SourceFetcher } from "../src/adapters/source-fetch.ts";
import { SourceSyncRepository } from "../src/repositories/source-sync.ts";
import { sourceSchema } from "@palsproxy/contracts";
import { nowSeconds } from "../src/services/auth.ts";
import { readFile } from "node:fs/promises";
import { migrationStatements } from "./fixtures/migration-statements.ts";

const input = {
  kind: "subscription_url",
  name: "Saved source",
  url: "https://upstream.example.invalid/sub?token=synthetic",
};
const uri =
  "ss://" + btoa("aes-128-gcm:synthetic") + "@edge.example.invalid:443#Node";
type Fixture = Awaited<ReturnType<typeof circleFixture>>;
async function create(f: Fixture, who = "alice") {
  const r = await requestAfterSourceInterval(f,"/sources", who, "POST", {
    ...input,
    url: input.url + "&run=" + crypto.randomUUID(),
  });
  assert.equal(r.status, 201, await r.clone().text());
  return sourceSchema.parse(await r.json());
}
function fetcher(
  f: Fixture,
  operation: () => Promise<string> = async () => uri,
) {
  const adapter = new SourceFetcher(f.env);
  adapter.fetch = operation;
  return adapter;
}
async function current(f: Fixture, id: string) {
  return sourceSchema.parse(
    await (await requestAfterSourceInterval(f,"/sources/" + id, "alice")).json(),
  );
}

test("two runners claim one task; a completed task is never fetched again", async (t) => {
  const f = await circleFixture(t),
    source = await create(f);
  let release!: () => void,
    started!: () => void,
    calls = 0;
  const wait = new Promise<void>((r) => {
    release = r;
  });
  const ready = new Promise<void>((r) => {
    started = r;
  });
  const adapter = fetcher(f, async () => {
    calls++;
    started();
    await wait;
    return uri;
  });
  const job = source.remote!.sync!.id;
  const first = runSyncAfterInterval(f.env, job, adapter);
  await ready;
  assert.equal(await runSyncAfterInterval(f.env, job, adapter), false);
  release();
  assert.equal(await first, true);
  assert.equal(await runSyncAfterInterval(f.env, job, adapter), false);
  assert.equal(calls, 1);
  const events = await f.db
    .prepare("SELECT actor_id,action,resource_id FROM audit_events WHERE id=?")
    .bind(job)
    .all();
  assert.deepEqual(events.results, [
    {
      actor_id: f.ids.alice,
      action: "source.sync_succeeded",
      resource_id: source.id,
    },
  ]);
  const activity = (await (await requestAfterSourceInterval(f,"/activity", "alice")).json()) as {
    items: { id: string; result: string }[];
  };
  assert.equal(
    activity.items.find((item) => item.id === job)?.result,
    "succeeded",
  );

  assert.equal((await current(f, source.id)).revision, 2);
});

test("an expired lease is reclaimed while an old runner cannot commit or mark it failed", async (t) => {
  const f = await circleFixture(t),
    source = await create(f),
    job = source.remote!.sync!.id;
  let release!: () => void, started!: () => void;
  const wait = new Promise<void>((r) => {
    release = r;
  });
  const ready = new Promise<void>((r) => {
    started = r;
  });
  const first = runSyncAfterInterval(
    f.env,
    job,
    fetcher(f, async () => {
      started();
      await wait;
      return uri.replace("#Node", "#Old");
    }),
  );
  await ready;
  await f.db
    .prepare("UPDATE source_sync_jobs SET lease_until=? WHERE id=?")
    .bind(nowSeconds() - 1, job)
    .run();
  assert.equal(await runSyncAfterInterval(f.env, job, fetcher(f)), true);
  release();
  await assert.rejects(first, { code: "revision_conflict" });
  const saved = await current(f, source.id);
  assert.equal(saved.nodes[0].name, "Node");
  assert.equal(saved.remote!.sync!.state, "succeeded");
  assert.equal(saved.remote!.last_error, null);
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM source_snapshots WHERE source_id=?")
      .bind(source.id)
      .first())!.n,
    2,
  );
});

test("suspension and source edits cancel pending work before any upstream request", async (t) => {
  const f = await circleFixture(t);
  for (const edit of ["suspend", "archive", "rename"]) {
    const source = await create(f);
    if (edit === "suspend")
      await f.db
        .prepare("UPDATE members SET status='suspended' WHERE id=?")
        .bind(f.ids.alice)
        .run();
    else
      await f.db
        .prepare("UPDATE sources SET revision=revision+1,status=? WHERE id=?")
        .bind(edit === "archive" ? "archived" : "active", source.id)
        .run();
    let calls = 0;
    await assert.rejects(
      () =>
        runSyncAfterInterval(
          f.env,
          source.remote!.sync!.id,
          fetcher(f, async () => {
            calls++;
            return uri;
          }),
        ),
      { code: "revision_conflict" },
    );
    assert.equal(calls, 0);
    assert.equal(
      (await f.db
        .prepare("SELECT state FROM source_sync_jobs WHERE id=?")
        .bind(source.remote!.sync!.id)
        .first())!.state,
      "cancelled",
    );
    await f.db
      .prepare("UPDATE members SET status='active' WHERE id=?")
      .bind(f.ids.alice)
      .run();
  }
});

test("creating Key's stored job has no bearer; revoked scope and resource scope are checked after fetching", async (t) => {
  const f = await circleFixture(t);
  for (const change of ["scope", "resource", "revoke"]) {
    const key = await f.createKey("alice", ["sources:write"], {
      ...f.policy,
      sources: { existing_ids: [], allow_create: true },
    });
    const source = await create(f, key.token);
    const job = source.remote!.sync!.id;
    const raw = await f.db
      .prepare("SELECT * FROM source_sync_jobs WHERE id=?")
      .bind(job)
      .first();
    assert.ok(!JSON.stringify(raw).includes(key.token));
    await assert.rejects(
      () =>
        runSyncAfterInterval(
          f.env,
          job,
          fetcher(f, async () => {
            if (change === "scope")
              await f.db
                .prepare("UPDATE api_keys SET scopes='[]' WHERE id=?")
                .bind(key.key.id)
                .run();
            if (change === "resource")
              await f.db
                .prepare(
                  "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.sources.existing_ids',json('[]')) WHERE id=?",
                )
                .bind(key.key.id)
                .run();
            if (change === "revoke")
              await f.db
                .prepare("UPDATE api_keys SET revoked_at=? WHERE id=?")
                .bind(nowSeconds(), key.key.id)
                .run();
            return uri;
          }),
        ),
      { code: "revision_conflict" },
    );
    const saved = await current(f, source.id);
    assert.equal(saved.nodes.length, 0);
    assert.equal(saved.revision, 1);
    assert.equal(saved.remote!.sync!.state, "cancelled");
  }
});

test("creating with a limited Key syncs its atomically granted source", async (t) => {
  const f = await circleFixture(t);
  const key = await f.createKey("alice", ["sources:write"], {
    ...f.policy,
    sources: { existing_ids: [], allow_create: true },
  });
  const source = await create(f, key.token);
  assert.equal(
    await runSyncAfterInterval(f.env, source.remote!.sync!.id, fetcher(f)),
    true,
  );
  assert.equal((await current(f, source.id)).nodes.length, 1);
});

test("repeatedly interrupted tasks terminate and can be retried without adding another source", async (t) => {
  const f = await circleFixture(t),
    source = await create(f),
    job = source.remote!.sync!.id;
  await f.db
    .prepare("UPDATE source_sync_jobs SET attempts=3 WHERE id=?")
    .bind(job)
    .run();
  let calls = 0;
  await assert.rejects(
    () =>
      runSyncAfterInterval(
        f.env,
        job,
        fetcher(f, async () => {
          calls++;
          return uri;
        }),
      ),
    { code: "source_sync_interrupted" },
  );
  assert.equal(calls, 0);
  assert.equal((await current(f, source.id)).remote!.sync!.state, "failed");
  assert.equal((await new SourceSyncRepository(f.env.DB).pending()).length, 0);
});

test("nullable first-sync migration preserves populated upstream records and encrypted snapshots", async (t) => {
  const f = await circleFixture(t),
    source = await create(f);
  await runSyncAfterInterval(f.env, source.remote!.sync!.id, fetcher(f));
  const before = await current(f, source.id);
  const remote = await f.db
    .prepare("SELECT * FROM source_remote WHERE source_id=?")
    .bind(source.id)
    .first();
  await f.db.batch([
    f.db.prepare("DROP TABLE source_sync_jobs"),
    f.db.prepare("DROP TABLE source_remote"),
    f.db.prepare(
      "CREATE TABLE source_remote(source_id TEXT PRIMARY KEY REFERENCES sources(id),sealed_url TEXT NOT NULL,last_success_at INTEGER NOT NULL,checked_at INTEGER NOT NULL,last_error TEXT,format TEXT NOT NULL CHECK(format IN ('clash','uri','base64-uri')))",
    ),
    f.db
      .prepare("INSERT INTO source_remote VALUES(?,?,?,?,?,?)")
      .bind(
        remote!.source_id,
        remote!.sealed_url,
        remote!.last_success_at,
        remote!.checked_at,
        remote!.last_error,
        remote!.format,
      ),
  ]);
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0037_source_sync_jobs.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await f.db.batch(
    migrationStatements(sql).map((statement) => f.db.prepare(statement)),
  );
  // Restore today's additive import setting before using the current reader.
  const settings = await readFile(
    new URL(
      "../../../packages/database/migrations/0039_source_import_format.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await f.db.batch(
    migrationStatements(settings).map((statement) => f.db.prepare(statement)),
  );
  const headers = await readFile(
    new URL(
      "../../../packages/database/migrations/0040_source_upstream_headers.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await f.db.batch(
    migrationStatements(headers).map((statement) => f.db.prepare(statement)),
  );
  const delegation = await readFile(
    new URL(
      "../../../packages/database/migrations/0042_source_sync_delegation.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await f.db.batch(
    migrationStatements(delegation).map((statement) => f.db.prepare(statement)),
  );
  assert.deepEqual(
    await f.db
      .prepare("SELECT * FROM source_remote WHERE source_id=?")
      .bind(source.id)
      .first(),
    remote,
  );
  const after = await current(f, source.id);
  assert.deepEqual(after.nodes, before.nodes);
  assert.equal(after.snapshot_id, before.snapshot_id);
  assert.equal(after.remote!.sync, null);
  assert.equal(
    (await f.db.prepare("PRAGMA foreign_key_check").all()).results.length,
    0,
  );
});

test("stored delegation generation is bound to the lease and rechecked before committing sync", async (t) => {
  const f = await circleFixture(t),
    source = await create(f);
  const repo = new SourceSyncRepository(f.env.DB);
  assert.equal(
    (await f.db
      .prepare("SELECT refresh_generation FROM source_sync_jobs WHERE id=?")
      .bind(source.remote!.sync!.id)
      .first())!.refresh_generation,
    null,
  );
  await f.db
    .prepare(
      "INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,next_run_at,updated_at) VALUES(?,?,0,3600,'active',9999999999,0)",
    )
    .bind(source.id, f.ids.alice)
    .run();
  await f.db
    .prepare("UPDATE source_sync_jobs SET refresh_generation=1 WHERE id=?")
    .bind(source.remote!.sync!.id)
    .run();
  const job = await repo.claim(source.remote!.sync!.id);
  assert.ok(job);
  assert.equal(job.refresh_generation, 1);
  await f.db.batch(repo.jobGuard(job));
  await assert.rejects(
    f.db.batch(repo.jobGuard({ ...job, refresh_generation: null })),
  );
  await assert.rejects(
    f.db.batch(repo.jobGuard({ ...job, source_id: crypto.randomUUID() })),
  );
  await f.db
    .prepare(
      "UPDATE source_refresh_schedules SET generation=generation+1 WHERE source_id=?",
    )
    .bind(source.id)
    .run();
  await assert.rejects(
    f.db.batch([
      f.db
        .prepare("UPDATE sources SET name='must roll back' WHERE id=?")
        .bind(source.id),
      ...repo.jobGuard(job),
    ]),
  );
  assert.equal((await current(f, source.id)).name, source.name);
});

test("an in-flight sync with a delegation cannot commit after that delegation changes", async (t) => {
  const f = await circleFixture(t),
    source = await create(f);
  await f.db
    .prepare(
      "INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,next_run_at,updated_at) VALUES(?,?,0,3600,'active',9999999999,0)",
    )
    .bind(source.id, f.ids.alice)
    .run();
  await f.db
    .prepare("UPDATE source_sync_jobs SET refresh_generation=1 WHERE id=?")
    .bind(source.remote!.sync!.id)
    .run();
  let calls = 0;
  await assert.rejects(
    runSyncAfterInterval(
      f.env,
      source.remote!.sync!.id,
      fetcher(f, async () => {
        calls++;
        await f.db
          .prepare(
            "UPDATE source_refresh_schedules SET generation=generation+1 WHERE source_id=?",
          )
          .bind(source.id)
          .run();
        return uri;
      }),
    ),
    { code: "revision_conflict" },
  );
  assert.equal(calls, 1);
  const after = await current(f, source.id);
  assert.equal(after.snapshot_id, source.snapshot_id);
  assert.equal(after.revision, source.revision);
  assert.equal(after.remote!.sync!.state, "cancelled");
  assert.equal(after.remote!.last_error, source.remote!.last_error);
});

test("a persistent owner delegation refreshes after logout without storing a session or Key in the task", async (t) => {
  const f = await circleFixture(t),
    source = await create(f);
  await f.db
    .prepare(
      "INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,next_run_at,updated_at) VALUES(?,?,0,3600,'active',9999999999,0)",
    )
    .bind(source.id, f.ids.alice)
    .run();
  await f.db
    .prepare(
      "UPDATE source_sync_jobs SET refresh_generation=1,authorization_sealed=NULL WHERE id=?",
    )
    .bind(source.remote!.sync!.id)
    .run();
  await f.db
    .prepare("UPDATE sessions SET revoked_at=? WHERE member_id=?")
    .bind(nowSeconds(), f.ids.alice)
    .run();
  assert.equal(
    await runSyncAfterInterval(f.env, source.remote!.sync!.id, fetcher(f)),
    true,
  );
  const row = await f.db
    .prepare("SELECT revision,snapshot_id FROM sources WHERE id=?")
    .bind(source.id)
    .first<any>();
  assert.equal(row.revision, source.revision + 1);
  assert.notEqual(row.snapshot_id, source.snapshot_id);
  assert.equal(
    await f.db
      .prepare("SELECT state FROM source_sync_jobs WHERE id=?")
      .bind(source.remote!.sync!.id)
      .first("state"),
    "succeeded",
  );
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) FROM api_keys WHERE member_id=?")
      .bind(f.ids.alice)
      .first("COUNT(*)"),
    0,
  );
});

test("a delegated Key is rechecked during the real fetch even when the task contains no HTTP principal", async (t) => {
  const f = await circleFixture(t),
    source = await create(f);
  const key = await f.createKey("alice", ["sources:write"], {
    ...f.policy,
    sources: { existing_ids: [source.id], allow_create: false },
  });
  const keyRow = await f.db
    .prepare("SELECT token_hash FROM api_keys WHERE id=?")
    .bind(key.key.id)
    .first<any>();
  await f.db
    .prepare(
      "INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,delegate_key_id,delegate_key_hash,next_run_at,updated_at) VALUES(?,?,0,3600,'active',?,?,9999999999,0)",
    )
    .bind(source.id, f.ids.alice, key.key.id, keyRow.token_hash)
    .run();
  await f.db
    .prepare(
      "UPDATE source_sync_jobs SET refresh_generation=1,authorization_sealed=NULL WHERE id=?",
    )
    .bind(source.remote!.sync!.id)
    .run();
  let calls = 0;
  await assert.rejects(
    runSyncAfterInterval(
      f.env,
      source.remote!.sync!.id,
      fetcher(f, async () => {
        calls++;
        await f.db
          .prepare("UPDATE api_keys SET scopes='[]' WHERE id=?")
          .bind(key.key.id)
          .run();
        return uri;
      }),
    ),
    { code: "revision_conflict" },
  );
  assert.equal(calls, 1);
  assert.equal((await current(f, source.id)).snapshot_id, source.snapshot_id);
  assert.equal(
    await f.db
      .prepare("SELECT state FROM source_sync_jobs WHERE id=?")
      .bind(source.remote!.sync!.id)
      .first("state"),
    "cancelled",
  );
});

test("persistent refresh writes only its current source index and never migrates unrelated sources", async (t) => {
  const f = await circleFixture(t),
    source = await create(f), unrelated = await create(f);
  await f.db
    .prepare(
      "INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,next_run_at,updated_at) VALUES(?,?,0,3600,'active',9999999999,0)",
    )
    .bind(source.id, f.ids.alice)
    .run();
  await f.db
    .prepare(
      "UPDATE source_sync_jobs SET refresh_generation=1,authorization_sealed=NULL WHERE id=?",
    )
    .bind(source.remote!.sync!.id)
    .run();
  await f.db
    .prepare("DELETE FROM source_limit_index WHERE source_id IN (?,?)")
    .bind(source.id, unrelated.id)
    .run();
  let calls = 0;
  await runSyncAfterInterval(
      f.env,
      source.remote!.sync!.id,
      fetcher(f, async () => {
        calls++;
        return uri;
      }),
    );
  assert.equal(calls, 1);
  assert.notEqual((await current(f, source.id)).snapshot_id, source.snapshot_id);
  assert.equal(await f.db.prepare("SELECT COUNT(*) FROM source_limit_index WHERE source_id=?").bind(unrelated.id).first("COUNT(*)"),0);
});

test("a delegated Key cannot merge an ungranted source account through periodic import", async (t) => {
  const f = await circleFixture(t),
    first = await create(f),
    second = await create(f);
  await runSyncAfterInterval(f.env, first.remote!.sync!.id, fetcher(f));
  const key = await f.createKey("alice", ["sources:write", "sources:policy"], {
    ...f.policy,
    sources: { existing_ids: [second.id], allow_create: false },
  });
  const keyRow = await f.db
    .prepare("SELECT token_hash FROM api_keys WHERE id=?")
    .bind(key.key.id)
    .first<any>();
  await f.db
    .prepare(
      "INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,delegate_key_id,delegate_key_hash,next_run_at,updated_at) VALUES(?,?,0,3600,'active',?,?,9999999999,0)",
    )
    .bind(second.id, f.ids.alice, key.key.id, keyRow.token_hash)
    .run();
  await f.db
    .prepare(
      "UPDATE source_sync_jobs SET refresh_generation=1,authorization_sealed=NULL WHERE id=?",
    )
    .bind(second.remote!.sync!.id)
    .run();
  await assert.rejects(
    runSyncAfterInterval(f.env, second.remote!.sync!.id, fetcher(f)),
    { code: "forbidden" },
  );
  assert.equal((await current(f, second.id)).snapshot_id, second.snapshot_id);
  const groups = (
    await f.db
      .prepare(
        "SELECT DISTINCT group_id FROM source_limit_bindings WHERE source_id IN (?,?)",
      )
      .bind(first.id, second.id)
      .all()
  ).results;
  assert.equal(groups.length, 2);
});
