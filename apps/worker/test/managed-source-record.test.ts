import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { sharedManagedSource } from "./fixtures/managed-record.ts";

test("managed source records read the server record and source writes cannot create a second editable copy", async (t) => {
  const f = await circleFixture(t);
  const id = await sharedManagedSource(f);
  const readSource = async (who = "alice") =>
    (await f.request(`/sources/${id}`, who)).json();
  const readMachine = async () =>
    (await f.request(`/machines/${id}`, "alice")).json();
  const legacy = {
    monthly_cost: 999,
    currency: "CNY",
    monthly_traffic_gb: 9,
    notes: "Legacy duplicate",
  };
  await f.db
    .prepare("UPDATE sources SET record=? WHERE id=?")
    .bind(JSON.stringify(legacy), id)
    .run();
  const machine = await readMachine();
  const record = {
    monthly_cost: 0,
    currency: "USD",
    monthly_traffic_gb: 150,
    notes: "Server record",
  };
  const key = await f.createKey("alice");
  const write = await f.request(
    `/machines/${id}/record`,
    "alice",
    "PUT",
    record,
    { "If-Match": `"${machine.revision}"` },
  );
  assert.equal(write.status, 200);
  for (const who of ["alice", "bob", key.token])
    assert.deepEqual((await readSource(who)).record, record);
  const shares = await (
    await f.request("/sources?view=shared", "alice")
  ).json();
  assert.deepEqual(
    shares.items.find((source: any) => source.id === id).record,
    record,
  );
  const source = await readSource();
  for (const who of ["alice", key.token]) {
    const response = await f.request(
      `/sources/${id}/record`,
      who,
      "PUT",
      legacy,
      { "If-Match": `"${source.revision}"` },
    );
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "source_kind_mismatch");
  }
  const patch = {
    name: "Renamed source",
    status: source.status,
    sharing: source.sharing,
    record: legacy,
  };
  assert.equal(
    (
      await f.request(`/sources/${id}`, "alice", "PATCH", patch, {
        "If-Match": `"${source.revision}"`,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await f.request(
        `/sources/${id}`,
        "alice",
        "PATCH",
        { ...patch, record },
        { "If-Match": `"${source.revision}"` },
      )
    ).status,
    200,
  );
  assert.deepEqual((await readSource()).record, record);
  assert.deepEqual(
    JSON.parse(
      (await f.db
        .prepare("SELECT record FROM sources WHERE id=?")
        .bind(id)
        .first<{ record: string }>())!.record,
    ),
    legacy,
  );
  assert.equal(
    (await readMachine()).desired_revision,
    machine.desired_revision,
  );
  const keyRecord = { ...record, notes: "Key updated server record" };
  assert.equal(
    (
      await f.request(`/machines/${id}/record`, key.token, "PUT", keyRecord, {
        "If-Match": `"${(await readMachine()).revision}"`,
      })
    ).status,
    200,
  );
  assert.deepEqual((await readMachine()).record, keyRecord);
  assert.deepEqual((await readSource("bob")).record, keyRecord);
  await f.request(`/api-keys/${key.key.id}/revoke`, "alice", "POST", {});
  assert.equal(
    (
      await f.request(`/machines/${id}/record`, key.token, "PUT", legacy, {
        "If-Match": `"${(await readMachine()).revision}"`,
      })
    ).status,
    401,
  );
  assert.deepEqual((await readMachine()).record, keyRecord);
  const current = await readMachine();
  const cleared = {
    ...record,
    monthly_cost: null,
    monthly_traffic_gb: null,
    notes: "",
  };
  assert.equal(
    (
      await f.request(`/machines/${id}/record`, "alice", "PUT", cleared, {
        "If-Match": `"${current.revision}"`,
      })
    ).status,
    200,
  );
  assert.deepEqual((await readSource("bob")).record, cleared);
  const latest = await readSource();
  const { record: _record, ...metadata } = { ...patch, record };
  assert.equal(
    (
      await f.request("/sources/" + id, "alice", "PATCH", metadata, {
        "If-Match": '"' + latest.revision + '"',
      })
    ).status,
    200,
  );
  assert.deepEqual((await readSource()).record, cleared);
});
