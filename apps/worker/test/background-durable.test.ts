import test from "node:test";
import assert from "node:assert/strict";
import { scheduled } from "../src/scheduled.ts";
import { backgroundCrons } from "../src/domain/background-schedule.ts";
import { circleFixture } from "./fixtures/circle.ts";
import type { Bindings } from "../src/types.ts";

test("durable mode forwards only schedule metadata and never executes inline after an unknown reply", async () => {
  let calls = 0;
  const env: Bindings = {
    BACKGROUND_EXECUTION_MODE: "durable",
    BACKGROUND_RUNNER: {
      idFromName(name: string) {
        assert.equal(name, "background:certificates");
        return "id";
      },
      get() {
        return {
          async fetch(url: string, init: RequestInit) {
            calls++;
            assert.equal(url, "https://palsproxy-background.internal/run");
            assert.deepEqual(JSON.parse(String(init.body)), {
              cron: backgroundCrons.certificates,
              scheduledTime: 123,
            });
            return new Response(null, { status: 503 });
          },
        };
      },
    } as any,
  };
  Object.defineProperty(env, "DB", {
    get() {
      assert.fail("must not fall back inline");
    },
  });
  await assert.rejects(
    scheduled(
      { cron: backgroundCrons.certificates, scheduledTime: 123 } as any,
      env,
    ),
    /unconfirmed/,
  );
  assert.equal(calls, 1);
  await assert.rejects(
    scheduled(
      { cron: backgroundCrons.certificates, scheduledTime: 123 } as any,
      { BACKGROUND_EXECUTION_MODE: "durable" },
    ),
    /not configured/,
  );
});

test("SQLite Durable Object runs the same formal subscription generation and rejects malformed internal jobs", async (t) => {
  const f = await circleFixture(t, { backgroundRuntime: true });
  const sourceResponse = await f.request("/sources", "alice", "POST", {
    name: "DO source",
    kind: "manual",
    nodes: [
      {
        name: "Trojan",
        protocol: "trojan",
        server: "private-generation.invalid",
        sni: "private-generation.invalid",
        port: 443,
        password: "synthetic-do-password",
      },
    ],
  });
  assert.equal(sourceResponse.status, 201);
  const source = await sourceResponse.json();
  const created = await f.request("/subscriptions", "alice", "POST", {
    name: "DO generation",
    target: "sing-box",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  });
  assert.equal(created.status, 201);
  const sub = await created.json();
  const path = `/subscriptions/${sub.id}/generations`;
  assert.equal(
    (await (await f.request(path, "alice")).json()).status,
    "pending",
  );
  await scheduled(
    { cron: backgroundCrons.subscriptions, scheduledTime: 0 } as any,
    f.env,
  );
  assert.equal((await (await f.request(path, "alice")).json()).items.length, 0);
  // Simulate a durable manual request whose immediate dispatch was interrupted.
  await f.db.prepare("INSERT INTO subscription_generation_state(requested_at,requested_revision,subscription_id) VALUES(?,1,?) ON CONFLICT(subscription_id) DO UPDATE SET requested_at=excluded.requested_at,requested_revision=1")
    .bind(new Date().toISOString(), sub.id).run();
  await scheduled(
    { cron: backgroundCrons.subscriptions, scheduledTime: 0 } as any,
    f.env,
  );
  const history = await (await f.request(path, "alice")).json();
  assert.equal(history.status, "succeeded");
  assert.equal(history.items[0].node_count, 1);
  assert(!JSON.stringify(history).includes("synthetic-do-password"));
  const ns = f.env.BACKGROUND_RUNNER!,
    stub = ns.get(ns.idFromName("background:subscriptions"));
  const send = (body: unknown) =>
    stub.fetch("https://palsproxy-background.internal/run", {
      method: "POST",
      body: JSON.stringify(body),
    });
  assert.equal((await send({ cron: "invalid", scheduledTime: 0 })).status, 400);
  assert.equal(
    (
      await send({
        cron: backgroundCrons.subscriptions,
        scheduledTime: 0,
        owner_id: f.ids.owner,
      })
    ).status,
    400,
  );
  assert.equal(
    (await send({ cron: backgroundCrons.subscriptions, scheduledTime: -1 }))
      .status,
    400,
  );
  assert.equal((await send("x".repeat(513))).status, 413);
  assert.equal(
    (await stub.fetch("https://palsproxy-background.internal/wrong")).status,
    404,
  );
});

test("SQLite DO drains a subscription backlog across overlapping deliveries without duplicate publications", async (t) => {
  const f = await circleFixture(t, { backgroundRuntime: true });
  const response = await f.request("/sources", "alice", "POST", {
    name: "Private backlog source",
    kind: "manual",
    nodes: [
      {
        name: "Trojan",
        protocol: "trojan",
        server: "backlog.invalid",
        sni: "backlog.invalid",
        port: 443,
        password: "synthetic-backlog-secret",
      },
    ],
  });
  assert.equal(response.status, 201);
  const source = await response.json();
  const ids: string[] = [];
  for (let i = 0; i < 10; i++) {
    const created = await f.request("/subscriptions", "alice", "POST", {
      name: `Backlog ${i}`,
      target: "sing-box",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    });
    assert.equal(created.status, 201);
    const id = (await created.json()).id;
    ids.push(id);
    await f.db.prepare("INSERT INTO subscription_generation_state(requested_at,requested_revision,subscription_id) VALUES(?,1,?) ON CONFLICT(subscription_id) DO UPDATE SET requested_at=excluded.requested_at,requested_revision=1")
      .bind(new Date().toISOString(), id).run();
  }
  const tick = () =>
    scheduled(
      { cron: backgroundCrons.subscriptions, scheduledTime: 123 } as any,
      f.env,
    );
  // Real DO requests may overlap while awaiting D1; services must retain their
  // database lease/publication guarantees, including after a rejected delivery.
  const overlapping = await Promise.allSettled([tick(), tick(), tick()]);
  assert(overlapping.some((result) => result.status === "fulfilled"));
  for (const result of overlapping) {
    if (result.status === "rejected")
      assert.match(String(result.reason), /unconfirmed/);
  }
  for (let i = 0; i < ids.length + 1; i++) await tick();
  for (const id of ids) {
    const historyResponse = await f.request(
      `/subscriptions/${id}/generations`,
      "alice",
    );
    assert.equal(historyResponse.status, 200);
    const history = await historyResponse.json();
    assert.equal(history.status, "succeeded");
    assert.equal(
      history.items.length,
      1,
      "repeated deliveries must not publish a second unchanged generation",
    );
    assert.equal(history.items[0].node_count, 1);
    assert(!JSON.stringify(history).includes("synthetic-backlog-secret"));
    const denied = await f.request(`/subscriptions/${id}/generations`, "bob");
    assert(
      [403, 404].includes(denied.status),
      "another member must not inspect a private queued subscription",
    );
  }
});
