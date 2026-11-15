import test from "node:test";
import assert from "node:assert/strict";
import { sourceSchema } from "@palsproxy/contracts";
import { circleFixture } from "./fixtures/circle.ts";
import { SourceRefreshScheduleRepository } from "../src/repositories/source-refresh-schedules.ts";
import { SourceService } from "../src/services/sources.ts";
import { SourceFetcher } from "../src/adapters/source-fetch.ts";
import { nowSeconds } from "../src/services/auth.ts";

type Fixture = Awaited<ReturnType<typeof circleFixture>>;
async function create(f: Fixture) {
  const response = await f.request("/sources", "alice", "POST", {
    name: "Scheduled API",
    kind: "subscription_url",
    url: "https://example.invalid/periodic",
    sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
  });
  assert.equal(response.status, 201);
  return sourceSchema.parse(await response.json());
}
async function read(f: Fixture, id: string, who = "alice") {
  return sourceSchema.parse(
    await (await f.request(`/sources/${id}`, who)).json(),
  );
}
async function save(
  f: Fixture,
  id: string,
  interval?: number | null,
  who = "alice",
  revision?: number,
) {
  const source = await read(f, id);
  return f.request(
    `/sources/${id}/import-settings`,
    who,
    "PUT",
    {
      input_format: "auto",
      ...(interval === undefined ? {} : { refresh_interval_seconds: interval }),
    },
    { "If-Match": `"${revision ?? source.revision}"` },
  );
}

test("owners configure, run and disable a periodic source through the existing settings API", async (t) => {
  const f = await circleFixture(t),
    source = await create(f);
  assert.equal(source.remote!.refresh, undefined);
  assert.equal((await save(f, source.id, 3600)).status, 200);
  const configured = await read(f, source.id);
  assert.equal(configured.remote!.refresh!.status, "active");
  assert.equal(configured.remote!.refresh!.interval_seconds, 3600);
  assert.equal(configured.remote!.refresh!.authorization, "owner");
  assert.ok(configured.remote!.refresh!.next_run_at! >= nowSeconds() + 3595);
  assert.equal((await read(f, source.id, "bob")).remote!.refresh, undefined);
  assert.equal(configured.remote!.sync!.state, "cancelled");
  const repo = new SourceRefreshScheduleRepository(f.env.DB);
  await f.db
    .prepare(
      "UPDATE source_refresh_schedules SET next_run_at=0 WHERE source_id=?",
    )
    .bind(source.id)
    .run();
  assert.deepEqual(await repo.dispatchDue(), { queued: 1 });
  const job = (await read(f, source.id)).remote!.sync!.id;
  const adapter = new SourceFetcher(f.env);
  adapter.fetch = async () =>
    "ss://" + btoa("aes-128-gcm:fixture") + "@edge.example.invalid:443#Node";
  await SourceService.runSyncJob(f.env, job, adapter);
  assert.equal((await read(f, source.id)).nodes.length, 1);
  assert.equal((await save(f, source.id, null)).status, 200);
  const disabled = (await read(f, source.id)).remote!.refresh!;
  assert.equal(disabled.status, "disabled");
  assert.equal(disabled.interval_seconds, null);
  assert.equal(disabled.next_run_at, null);
  assert.deepEqual(await repo.dispatchDue(), { queued: 0 });
});

test("settings preserve omitted delegation, require explicit reauthorization, and reject invalid or stale writes", async (t) => {
  const f = await circleFixture(t),
    source = await create(f);
  const key = await f.createKey("alice", ["sources:write"], {
    ...f.policy,
    sources: { existing_ids: [source.id], allow_create: false },
  });
  assert.equal((await save(f, source.id, 21600, key.token)).status, 200);
  assert.equal(
    (await read(f, source.id)).remote!.refresh!.authorization,
    "key",
  );
  await f.db
    .prepare("UPDATE api_keys SET scopes='[]' WHERE id=?")
    .bind(key.key.id)
    .run();
  const blocked = (await read(f, source.id)).remote!.refresh!;
  assert.equal(blocked.status, "blocked");
  assert.equal((await save(f, source.id)).status, 200);
  assert.deepEqual((await read(f, source.id)).remote!.refresh, blocked);
  assert.equal((await save(f, source.id, 43200)).status, 200);
  const refreshed = await read(f, source.id);
  assert.equal(refreshed.remote!.refresh!.authorization, "owner");
  assert.equal(refreshed.remote!.refresh!.status, "active");
  assert.equal((await save(f, source.id, 60)).status, 400);
  assert.equal(
    (await save(f, source.id, 86400, "alice", source.revision)).status,
    409,
  );
  assert.equal((await save(f, source.id, null, "bob")).status, 403);
  assert.deepEqual(await read(f, source.id), refreshed);
});

test("creation atomically stores the cycle and new Key resource grant, while idempotent replay preserves delegation state", async (t) => {
  const f = await circleFixture(t);
  for (const who of ["alice", "key"]) {
    const key =
      who === "key"
        ? await f.createKey("alice", ["sources:write"], {
            ...f.policy,
            sources: { existing_ids: [], allow_create: true },
          })
        : undefined;
    const actor = key?.token ?? "alice";
    const input = {
      name: "Created with cycle",
      kind: "subscription_url",
      url: "https://example.invalid/create-" + who,
      refresh_interval_seconds: 21600,
    };
    const headers = { "Idempotency-Key": crypto.randomUUID() };
    const response = await f.request("/sources", actor, "POST", input, headers);
    assert.equal(response.status, 201, await response.clone().text());
    const created = sourceSchema.parse(await response.json());
    const saved = await read(f, created.id);
    assert.deepEqual(saved.remote!.refresh, created.remote!.refresh);
    assert.equal(saved.remote!.refresh!.authorization, key ? "key" : "owner");
    assert.equal(saved.remote!.refresh!.interval_seconds, 21600);
    assert.equal(saved.remote!.sync!.state, "queued");
    if (key) {
      const actor = await new SourceRefreshScheduleRepository(f.env.DB).actor(
        created.id,
        1,
      );
      assert.equal(actor.key!.key_id, key.key.id);
      assert.ok(actor.key!.policy!.sources.existing_ids.includes(created.id));
    }
    assert.equal((await save(f, created.id, null)).status, 200);
    const replay = await f.request("/sources", actor, "POST", input, headers);
    assert.equal(replay.status, 201);
    assert.deepEqual(sourceSchema.parse(await replay.json()), created);
    assert.equal(
      (await read(f, created.id)).remote!.refresh!.status,
      "disabled",
    );
    assert.equal(
      await f.db
        .prepare("SELECT COUNT(*) n FROM source_sync_jobs WHERE source_id=?")
        .bind(created.id)
        .first("n"),
      1,
    );
    const conflict = await f.request(
      "/sources",
      actor,
      "POST",
      { ...input, refresh_interval_seconds: 3600 },
      headers,
    );
    assert.equal(conflict.status, 409);
  }
});

test("omitted or null creation cycles stay manual and unsupported cycles create no resource", async (t) => {
  const f = await circleFixture(t);
  for (const extra of [{}, { refresh_interval_seconds: null }]) {
    const response = await f.request("/sources", "alice", "POST", {
      name: "Manual refresh",
      kind: "subscription_url",
      url: "https://example.invalid/manual",
      ...extra,
    });
    assert.equal(response.status, 201);
    const source = sourceSchema.parse(await response.json());
    assert.equal((await read(f, source.id)).remote!.refresh, undefined);
  }
  const invalid = await f.request("/sources", "alice", "POST", {
    name: "Invalid interval",
    kind: "subscription_url",
    url: "https://example.invalid/invalid",
    refresh_interval_seconds: 60,
  });
  assert.equal(invalid.status, 400);
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) n FROM sources WHERE name='Invalid interval'")
      .first("n"),
    0,
  );
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) n FROM source_refresh_schedules")
      .first("n"),
    0,
  );
});
