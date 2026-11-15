import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";

test("machine revocation requires owned credential scope and invalidates pairing and heartbeat", async (t) => {
  const f = await circleFixture(t);
  const machine = await (
    await f.request("/machines", "alice", "POST", { name: "Revocation" })
  ).json();
  const issuanceKey = crypto.randomUUID();
  const issue = () =>
    f.request(
      "/machines/" + machine.id + "/enrollment",
      "alice",
      "POST",
      {},
      { "If-Match": '"1"', "Idempotency-Key": issuanceKey },
    );
  const issued = await (await issue()).json();
  const token = "pm_" + "e".repeat(64);
  const paired = await f.request(
    "/agent/enroll",
    "unknown",
    "POST",
    { machine_token: token },
    { Authorization: "Bearer " + issued.token },
  );
  assert.equal(paired.status, 200);
  const key = await f.createKey("alice", ["machines:enroll"], {
    ...f.policy,
    machines: { existing_ids: [machine.id] },
  });
  const wrong = await f.createKey("alice", ["machines:write"], {
    ...f.policy,
    machines: { existing_ids: [machine.id] },
  });
  const empty = await f.createKey("alice", ["machines:enroll"]);
  const revoke = (who: string, version: number) =>
    f.request(
      "/machines/" + machine.id + "/revoke",
      who,
      "POST",
      {},
      { "If-Match": `"${version}"` },
    );
  assert.equal((await revoke("owner", 3)).status, 409);
  assert.equal((await revoke(wrong.token, 3)).status, 403);
  assert.equal((await revoke(empty.token, 3)).status, 403);
  assert.equal((await revoke(key.token, 2)).status, 409);
  assert.equal((await revoke(key.token, 3)).status, 200);
  assert.equal((await revoke(key.token, 3)).status, 409);
  const current = await (
    await f.request("/machines/" + machine.id, "alice")
  ).json();
  assert.equal(current.enrollment_state, "revoked");
  assert.equal(current.revision, 4);
  const heartbeat = await f.request(
    "/agent/heartbeat",
    "unknown",
    "POST",
    {
      boot_id: crypto.randomUUID(),
      sequence: 1,
      sampled_at: new Date().toISOString(),
      agent_version: "test",
      applied_revision: 0,
      core_state: "unknown",
    },
    { Authorization: "Bearer " + token },
  );
  assert.equal(heartbeat.status, 401);
  assert.equal(
    (
      await f.request(
        "/agent/enroll",
        "unknown",
        "POST",
        { machine_token: token },
        { Authorization: "Bearer " + issued.token },
      )
    ).status,
    409,
  );
  assert.equal((await issue()).status, 409);
  const audit = await f.db
    .prepare(
      "SELECT COUNT(*) AS n FROM audit_events WHERE resource_id=? AND action='machine.revoked'",
    )
    .bind(machine.id)
    .first<{ n: number }>();
  assert.equal(audit!.n, 1);
});
