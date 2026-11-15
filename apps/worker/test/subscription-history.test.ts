import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";

test("history pagination stays ordered without duplicates when a new configuration is saved between pages", async (t) => {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Paged history",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          password: "synthetic",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  const input = {
    name: "Configuration 1",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  };
  const created = await f.request("/subscriptions", "alice", "POST", input);
  assert.equal(created.status, 201);
  const sub = await created.json(),
    path = `/subscriptions/${sub.id}`;
  const save = async (revision: number) => {
    const result = await f.request(
      path,
      "alice",
      "PUT",
      { ...input, name: `Configuration ${revision + 1}` },
      { "If-Match": `"${revision}"` },
    );
    assert.equal(result.status, 200, await result.clone().text());
  };
  for (let revision = 1; revision < 52; revision++) await save(revision);
  const first = await (await f.request(path + "/history", "alice")).json();
  assert.equal(first.items.length, 50);
  assert.equal(first.next_cursor, "3");
  await save(52);
  const second = await (
    await f.request(path + "/history?cursor=" + first.next_cursor, "alice")
  ).json();
  assert.deepEqual(
    second.items.map((row: any) => row.revision),
    [2, 1],
  );
  assert.equal(second.next_cursor, null);
  assert.equal(second.current_configuration_revision, 53);
  const revisions = [...first.items, ...second.items].map(
    (row: any) => row.revision,
  );
  assert.deepEqual(
    revisions,
    Array.from({ length: 52 }, (_, index) => 52 - index),
  );
  for (const cursor of ["0", "-1", "1.5", "9007199254740992"])
    assert.equal(
      (await f.request(path + "/history?cursor=" + cursor, "alice")).status,
      400,
    );
});

test("successful configuration history is encrypted, atomic, owner scoped and distinct from metadata revisions", async (t) => {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "History source",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "private-history.invalid",
          port: 443,
          password: "history-secret-canary",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  const input = {
    name: "First configuration",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  };
  const headers = { "Idempotency-Key": crypto.randomUUID() };
  const created = await f.request(
    "/subscriptions",
    "alice",
    "POST",
    input,
    headers,
  );
  assert.equal(created.status, 201);
  const sub = await created.json();
  assert.equal(
    (await f.request("/subscriptions", "alice", "POST", input, headers)).status,
    201,
  );
  const path = `/subscriptions/${sub.id}`,
    history = path + "/history";
  let list = await (await f.request(history, "alice")).json();
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].action, "created");
  assert.equal(list.current_configuration_revision, 1);
  const first = list.items[0];
  const detail = await (
    await f.request(history + "/" + first.id, "alice")
  ).json();
  assert.deepEqual(detail.input, input);
  assert(!JSON.stringify(detail).includes("history-secret-canary"));
  const stored = await f.db
    .prepare("SELECT spec_ciphertext FROM subscription_history WHERE id=?")
    .bind(first.id)
    .first<string>("spec_ciphertext");
  assert(typeof stored === "string" && stored.startsWith("v1."));
  assert(!stored.includes("First configuration"));
  assert(!stored.includes("history-secret-canary"));
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        { ...input, name: "Second configuration" },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        { ...input, name: "Conflict" },
        { "If-Match": '"1"' },
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await f.request(
        path + "/status",
        "alice",
        "PUT",
        { status: "paused" },
        { "If-Match": '"2"' },
      )
    ).status,
    200,
  );
  list = await (await f.request(history, "alice")).json();
  assert.equal(list.items.length, 2);
  assert.equal(list.current_revision, 3);
  assert.equal(list.current_configuration_revision, 2);
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        { ...input, name: "Third configuration" },
        { "If-Match": '"3"' },
      )
    ).status,
    200,
  );
  list = await (await f.request(history, "alice")).json();
  assert.deepEqual(
    list.items.map((x: any) => x.revision),
    [4, 2, 1],
  );
  assert(!list.items.some((x: any) => x.action === "baseline"));
  assert.equal((await f.request(history + "?cursor=bad", "alice")).status, 400);
  assert.deepEqual(
    (await (await f.request(history + "?cursor=4", "alice")).json()).items.map(
      (x: any) => x.revision,
    ),
    [2, 1],
  );
  for (const who of ["owner", "bob"]) {
    assert.equal((await f.request(history, who)).status, 404);
    assert.equal((await f.request(history + "/" + first.id, who)).status, 404);
  }
  const key = await f.createKey("alice", ["subscriptions:read"], {
    ...f.policy,
    subscriptions: { existing_ids: [sub.id], allow_create: false },
  });
  assert.equal((await f.request(history, key.token)).status, 200);
  const wrong = await f.createKey("alice", ["subscriptions:read"], {
    ...f.policy,
    subscriptions: { existing_ids: [], allow_create: false },
  });
  assert.equal((await f.request(history, wrong.token)).status, 403);
  // Simulate a pre-history installation: the first new save captures the previous configuration once.
  await f.db
    .prepare("DELETE FROM subscription_history WHERE subscription_id=?")
    .bind(sub.id)
    .run();
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        { ...input, name: "After upgrade" },
        { "If-Match": '"4"' },
      )
    ).status,
    200,
  );
  list = await (await f.request(history, "alice")).json();
  assert.deepEqual(
    list.items.map((x: any) => x.action),
    ["updated", "baseline"],
  );
  assert.equal(list.items[1].actor_id, null);
  const baseline = await (
    await f.request(history + "/" + list.items[1].id, "alice")
  ).json();
  assert.equal(baseline.input.name, "Third configuration");
  const before = list.items[0].id;
  await f.db
    .prepare(
      "UPDATE subscription_history SET spec_ciphertext=(SELECT spec_ciphertext FROM subscription_history WHERE id=?) WHERE id=?",
    )
    .bind(list.items[1].id, before)
    .run();
  const tampered = await f.request(history + "/" + before, "alice");
  assert.equal(tampered.status, 503);
  assert(!(await tampered.text()).includes("Third configuration"));
  assert.equal(
    (await f.request(path, "alice", "DELETE", undefined, { "If-Match": '"5"' }))
      .status,
    200,
  );
  assert.equal(
    await f.db
      .prepare(
        "SELECT count(*) AS n FROM subscription_history WHERE subscription_id=?",
      )
      .bind(sub.id)
      .first("n"),
    0,
  );
});
