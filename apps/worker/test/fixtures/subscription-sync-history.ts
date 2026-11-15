import {runSyncAfterInterval} from "./source-interval.ts";
import app from "../../src/index.ts";
import assert from "node:assert/strict";
import type { circleFixture } from "./circle.ts";
import { SourceService } from "../../src/services/sources.ts";
import { SourceFetcher } from "../../src/adapters/source-fetch.ts";
import { SourceRefreshScheduleRepository } from "../../src/repositories/source-refresh-schedules.ts";
import { AppError } from "../../src/services/errors.ts";

export async function subscriptionSyncHistory(
  f: Awaited<ReturnType<typeof circleFixture>>,
) {
  // Create through the authenticated app without a background execution context so this fixture owns the sync runner.
  const response = await app.request(
    f.env.APP_ORIGIN + "/api/v1/sources",
    {
      method: "POST",
      headers: {
        Origin: f.env.APP_ORIGIN!,
        Cookie: f.cookies.alice,
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify({
        name: "Friends’ routes",
        kind: "subscription_url",
        url: "https://sync-history.invalid/sub?token=private-canary",
        refresh_interval_seconds: 3600,
        sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
      }),
    },
    f.env,
  );
  assert.equal(response.status, 201, await response.clone().text());
  const source = await response.json();
  const uri = (host: string, name: string) =>
    `ss://${btoa("aes-128-gcm:private-password")}@${host}.invalid:443#${name}`;
  const adapter = new SourceFetcher(f.env);
  adapter.fetch = async () =>
    [uri("stable", "Old"), uri("removed", "Gone")].join("\n");
  assert.equal(
    await runSyncAfterInterval(f.env, source.remote.sync.id, adapter),
    true,
  );
  const created = await f.request("/subscriptions", "bob", "POST", {
    name: "Daily connection",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  });
  assert.equal(created.status, 201, await created.clone().text());
  const sub = await created.json();
  const run = async (failure = false) => {
    await f.db
      .prepare(
        "UPDATE source_refresh_schedules SET next_run_at=0 WHERE source_id=?",
      )
      .bind(source.id)
      .run();
    const dispatched = await new SourceRefreshScheduleRepository(
      f.env.DB,
    ).dispatchDue();
    assert.equal(dispatched.queued, 1);
    const id = await f.db
      .prepare(
        "SELECT id FROM source_sync_jobs WHERE source_id=? AND state='queued'",
      )
      .bind(source.id)
      .first<string>("id");
    assert(id);
    if (failure)
      await assert.rejects(runSyncAfterInterval(f.env, id, adapter), {
        code: "source_fetch_failed",
      });
    else await runSyncAfterInterval(f.env, id, adapter);
    return id;
  };
  adapter.fetch = async () =>
    [uri("stable", "Renamed"), uri("added", "New")].join("\n");
  const success = await run();
  adapter.fetch = async () => {
    throw new AppError("source_fetch_failed", 503, "private-error-canary");
  };
  const failed = await run(true);
  return { source, sub, success, failed };
}
