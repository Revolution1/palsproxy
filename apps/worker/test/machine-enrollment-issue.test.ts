import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { machineEnrollmentIssuedSchema } from "@palsproxy/contracts";

test("enrollment issuance is scoped, recoverable and invalidated after replacement or consumption", async (t) => {
  const f = await circleFixture(t);
  const created = await f.request("/machines", "alice", "POST", {
    name: "Pairing server",
  });
  assert.equal(created.status, 201);
  const machine = await created.json();
  const key = await f.createKey("alice", ["machines:enroll"], {
    ...f.policy,
    machines: { existing_ids: [machine.id] },
  });
  const write = await f.createKey("alice", ["machines:write"], {
    ...f.policy,
    machines: { existing_ids: [machine.id] },
  });
  const empty = await f.createKey("alice", ["machines:enroll"]);
  const issue = (who: string, rev: number, requestKey = crypto.randomUUID()) =>
    f.request(
      "/machines/" + machine.id + "/enrollment",
      who,
      "POST",
      {},
      { "If-Match": `"${rev}"`, "Idempotency-Key": requestKey },
    );
  assert.equal((await issue(write.token, 1)).status, 403);
  assert.equal((await issue(empty.token, 1)).status, 403);
  assert.equal((await issue("owner", 1)).status, 409);
  const requestKey = crypto.randomUUID();
  const responses = await Promise.all([
    issue(key.token, 1, requestKey),
    issue(key.token, 1, requestKey),
  ]);
  assert.deepEqual(
    responses.map((r) => r.status),
    [200, 200],
  );
  const results = await Promise.all(responses.map((r) => r.json()));
  assert.deepEqual(results[0], results[1]);
  const first = machineEnrollmentIssuedSchema.parse(results[0]);
  assert.equal(first.revision, 2);
  const receipt = await f.db
    .prepare(
      "SELECT response_json,response_sealed FROM operation_receipts WHERE resource_kind='machine_enrollment'",
    )
    .first<{ response_json: string | null; response_sealed: string }>();
  assert.equal(receipt!.response_json, null);
  assert.ok(!receipt!.response_sealed.includes(first.token));
  const second = machineEnrollmentIssuedSchema.parse(
    await (await issue("alice", 2)).json(),
  );
  assert.notEqual(second.token, first.token);
  const old = await issue(key.token, 1, requestKey);
  assert.equal(old.status, 409);
  assert.equal((await old.json()).error.code, "idempotency_unavailable");
  const pair = (token: string) =>
    f.request(
      "/agent/enroll",
      "unknown",
      "POST",
      { machine_token: "pm_" + "a".repeat(64) },
      { Authorization: "Bearer " + token },
    );
  assert.equal((await pair(first.token)).status, 409);
  assert.equal((await pair(second.token)).status, 200);
  assert.equal((await issue(key.token, 4)).status, 409);
  assert.equal(
    (await f.request("/machines/" + machine.id, "alice")).status,
    200,
  );
});
