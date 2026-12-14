import { seedHeartbeat } from "./fixtures/observation.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { sharedManagedSource } from "./fixtures/managed-record.ts";

test("only owner can reset pairing and confirm current machine deletion impact", async (t) => {
  const f = await circleFixture(t),
    id = await sharedManagedSource(f),
    path = "/machines/" + id;
  const get = async (suffix = "") =>
    (await f.request(path + suffix, "alice", "GET")).json();
  const post = async (action: string, revision: number, input = {}) =>
    f.request(path + "/" + action, "alice", "POST", input, {
      "If-Match": '"' + revision + '"',
    });
  const now = new Date().toISOString();
  await seedHeartbeat(
    f.db,
    id,
    {
      boot_id: crypto.randomUUID(),
      sequence: 1,
      sampled_at: now,
      agent_version: "test",
      core_state: "running",
      applied_revision: 1,
    },
    now,
  );
  const subscription = await f.request("/subscriptions", "alice", "POST", {
    name: "Travel",
    target: "clash-meta",
    inputs: [{ source_id: id, required: true, selector: { mode: "all" } }],
  });
  if (subscription.status !== 201)
    assert.fail((await subscription.json()).error.code);
  const initial = await get();
  assert.equal(
    (await f.request(path + "/delete-impact", "owner", "GET")).status,
    404,
  );
  const reset = await post("reset-pairing", initial.revision);
  assert.equal(reset.status, 200, await reset.text());
  const pending = await get();
  assert.equal(pending.enrollment_state, "pending");
  assert.equal(pending.heartbeat, null);
  const issued = await post("enrollment", pending.revision);
  assert.equal(issued.status, 200);
  const token = (await issued.json()).token,
    machine_token = "pm_" + "c".repeat(64);
  const enroll = await f.request(
    "/agent/enroll",
    "unknown",
    "POST",
    { machine_token },
    { Authorization: "Bearer " + token },
  );
  assert.equal((await enroll.json()).machine_id, id);
  const beat = () =>
    f.request(
      "/agent/heartbeat",
      "unknown",
      "POST",
      {
        boot_id: crypto.randomUUID(),
        sequence: 1,
        sampled_at: new Date().toISOString(),
        agent_version: "test",
        applied_revision: 1,
        core_state: "running",
      },
      { Authorization: "Bearer " + machine_token },
    );
  assert.equal((await beat()).status, 200);
  assert.equal((await get()).heartbeat.core_state, "running");
  const impact = await get("/delete-impact");
  assert.equal(impact.nodes, 1, JSON.stringify(impact));
  assert.equal(impact.subscriptions, 1);
  const revision = impact.machine_revision;
  assert.equal((await post("delete", revision, { impact })).status, 400);
  assert.equal(
    (
      await f.request(
        path + "/delete",
        "owner",
        "POST",
        { impact, confirm: true },
        { "If-Match": '"' + revision + '"' },
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await post("delete", revision, {
        impact: { ...impact, nodes: 0 },
        confirm: true,
      })
    ).status,
    409,
  );
  const deleted = await post("delete", revision, { impact, confirm: true });
  assert.equal(deleted.status, 200, await deleted.text());
  assert.equal((await beat()).status, 401);
  assert.equal(
    (
      await f.request(
        "/agent/enroll",
        "unknown",
        "POST",
        { machine_token },
        { Authorization: "Bearer " + token },
      )
    ).status,
    409,
  );
  assert.equal((await f.request(path, "alice", "GET")).status, 404);
  assert.ok(
    await f.db
      .prepare("SELECT deleted_at FROM sources WHERE id=?")
      .bind(id)
      .first("deleted_at"),
  );
  assert.ok(
    await f.db
      .prepare("SELECT archived_at FROM node_instances WHERE machine_id=?")
      .bind(id)
      .first("archived_at"),
  );
  assert.equal(
    await f.db
      .prepare("SELECT count(*) FROM source_managed_nodes WHERE source_id=?")
      .bind(id)
      .first("count(*)"),
    0,
  );
});
