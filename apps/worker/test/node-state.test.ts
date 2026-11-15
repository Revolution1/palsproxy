import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { sharedManagedSource } from "./fixtures/managed-record.ts";
import { digest } from "../src/services/setup.ts";
import { AgentConfigService } from "../src/services/agent-configs.ts";
import { ManagedSourceReader } from "../src/services/managed-source-reader.ts";

test("pause removes distribution and Agent configuration without archiving, resume keeps identity and applies current grants", async (t) => {
  const f = await circleFixture(t),
    id = await sharedManagedSource(f);
  const token = "pm_" + "c".repeat(64);
  await f.db
    .prepare(
      "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
    )
    .bind(crypto.randomUUID(), id, await digest(token))
    .run();
  const agent = new AgentConfigService(f.env);
  const before = await agent.read("Bearer " + token);
  await f.request(
    "/agent/heartbeat",
    "unknown",
    "POST",
    {
      boot_id: crypto.randomUUID(),
      sequence: 1,
      sampled_at: new Date().toISOString(),
      agent_version: "test",
      core_state: "running",
      applied_revision: before.revision,
    },
    { Authorization: "Bearer " + token },
  );
  const principal = {
    id: f.ids.alice,
    role: "member" as const,
    kind: "session" as const,
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  const reader = new ManagedSourceReader(f.env, principal),
    prepared = await reader.prepare(id);
  await reader.repo.assertCurrent(principal, prepared.guard);
  let snapshot = await (
    await f.request(`/machines/${id}/nodes`, "alice")
  ).json();
  const node = snapshot.items[0],
    path = `/machines/${id}/nodes/${node.node_id}/state`;
  const revision = snapshot.machine_revision;
  const set = (paused: boolean, rev = revision, actor = "alice") =>
    f.request(
      path,
      actor,
      "PUT",
      { paused, node_revision: node.revision },
      { "If-Match": `"${rev}"` },
    );
  assert.equal((await set(true)).status, 200);
  await assert.rejects(reader.repo.assertCurrent(principal, prepared.guard), {
    code: "managed_source_changed",
  });
  await assert.rejects(reader.prepare(id), { code: "subscription_empty" });
  assert.equal((await set(true)).status, 409);
  snapshot = await (await f.request(`/machines/${id}/nodes`, "alice")).json();
  assert.equal(snapshot.items[0].paused, true);
  assert.equal(snapshot.items[0].node_id, node.node_id);
  assert.equal(snapshot.items[0].revision, node.revision);
  assert.equal(snapshot.desired_revision, before.revision + 1);
  assert.deepEqual(
    (await (await f.request(`/sources/${id}`, "alice")).json()).nodes,
    [],
  );
  const stopped = await agent.read("Bearer " + token);
  assert.deepEqual(stopped.nodes, []);
  assert.equal(stopped.revision, snapshot.desired_revision);
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) AS n FROM node_listeners WHERE node_id=?")
      .bind(node.node_id)
      .first("n"),
    1,
  );
  assert.equal(
    await f.db
      .prepare("SELECT archived_at FROM node_instances WHERE id=?")
      .bind(node.node_id)
      .first("archived_at"),
    null,
  );
  // Revoking a member while paused must not re-enable them on resume.
  await f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(f.ids.bob)
    .run();
  assert.equal((await set(false, snapshot.machine_revision)).status, 200);
  const resumed = await agent.read("Bearer " + token);
  assert.equal(resumed.nodes.length, 1);
  assert.equal(resumed.nodes[0].node_id, node.node_id);
  assert(!resumed.nodes[0].members.some((m) => m.member_id === f.ids.bob));
  assert.equal(
    (await (await f.request(`/machines/${id}/nodes`, "alice")).json()).items[0]
      .paused,
    false,
  );
  const api = await (await f.request("/openapi.json")).json();
  const op = api.paths["/api/v1/machines/{id}/nodes/{nodeId}/state"].put;
  assert.equal(op.operationId, "setNodeState");
  assert(op.parameters.some((p: any) => p.name === "If-Match"));
});

test("pause requires current machine ownership, key grants and revisions; migration preserves existing nodes", async (t) => {
  const f = await circleFixture(t),
    id = await sharedManagedSource(f);
  let snapshot = await (
    await f.request(`/machines/${id}/nodes`, "alice")
  ).json();
  const node = snapshot.items[0],
    path = `/machines/${id}/nodes/${node.node_id}/state`;
  const body = { paused: true, node_revision: node.revision },
    headers = { "If-Match": `"${snapshot.machine_revision}"` };
  for (const who of ["bob", "owner"])
    assert.equal(
      (await f.request(path, who, "PUT", body, headers)).status,
      409,
    );
  const key = await f.createKey("alice", ["machines:write"], {
    ...f.policy,
    machines: { existing_ids: [id], allow_create: false },
  });
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.machines.existing_ids',json('[]')) WHERE token_hash=?",
    )
    .bind(await digest(key.token))
    .run();
  assert.equal(
    (await f.request(path, key.token, "PUT", body, headers)).status,
    409,
  );
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        { ...body, node_revision: 999 },
        headers,
      )
    ).status,
    409,
  );
  assert.equal(
    (await f.request(path, "alice", "PUT", { ...body, paused: "yes" }, headers))
      .status,
    400,
  );
  const rows = await f.db
    .prepare("SELECT id,machine_id,name,archived_at FROM node_instances")
    .all();
  await f.db.prepare("ALTER TABLE node_instances DROP COLUMN paused").run();
  await f.db
    .prepare(
      (
        await readFile(
          new URL(
            "../../../packages/database/migrations/0063_node_pause.sql",
            import.meta.url,
          ),
          "utf8",
        )
      ).trim(),
    )
    .run();
  assert.deepEqual(
    (
      await f.db
        .prepare("SELECT id,machine_id,name,archived_at FROM node_instances")
        .all()
    ).results,
    rows.results,
  );
  assert.equal(
    await f.db
      .prepare("SELECT paused FROM node_instances WHERE id=?")
      .bind(node.node_id)
      .first("paused"),
    0,
  );
  assert.equal(
    (await f.request(path, "alice", "PUT", body, headers)).status,
    200,
  );
});
