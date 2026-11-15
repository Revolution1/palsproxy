import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";

test("machine records are owner-scoped notes, preserve zero and do not configure the Agent", async (t) => {
  const f = await circleFixture(t);
  const initial = await (
    await f.request("/machines", "alice", "POST", { name: "Recorded server" })
  ).json();
  const path = "/machines/" + initial.id;
  const record = {
    monthly_cost: 0,
    currency: "USD",
    monthly_traffic_gb: 150,
    notes: "Local test",
  };
  const put = (who: string, revision: number, input: unknown = record) =>
    f.request(path + "/record", who, "PUT", input, {
      "If-Match": `"${revision}"`,
    });
  assert.equal((await put("owner", 1)).status, 409);
  assert.equal(
    (await put("alice", 1, { ...record, monthly_cost: -1 })).status,
    400,
  );
  const key = await f.createKey("alice", ["machines:write"], {
    ...f.policy,
    machines: { existing_ids: [initial.id] },
  });
  assert.equal((await put(key.token, 1)).status, 200);
  const updated = await (await f.request(path, "alice")).json();
  assert.deepEqual(updated.record, record);
  assert.equal(updated.desired_revision, 0);
  assert.equal(updated.heartbeat, null);
  assert.equal(updated.enrollment_state, "pending");
  assert.equal((await put(key.token, 1)).status, 409);
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        { name: "Rename only" },
        { "If-Match": '"2"' },
      )
    ).status,
    200,
  );
  assert.deepEqual(
    (await (await f.request(path, "alice")).json()).record,
    record,
  );
  assert.equal(
    (
      await put(key.token, 3, {
        ...record,
        monthly_cost: null,
        monthly_traffic_gb: null,
      })
    ).status,
    200,
  );
  assert.equal(
    (await (await f.request(path, "alice")).json()).record.monthly_cost,
    null,
  );
});
