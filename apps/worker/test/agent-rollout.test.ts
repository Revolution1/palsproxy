import test from "node:test";
import assert from "node:assert/strict";
import {
  rolloutURL,
  transition,
  newer,
  type RolloutEvent,
  type Decision,
} from "../src/adapters/agent-rollout.ts";
import { circleFixture } from "./fixtures/circle.ts";

const target = "0.1.0-rc.5",
  version = "0.1.0-rc.4";
const offer = (machine: string) =>
  ({
    action: "observe",
    machine,
    target,
    version,
    boot: "original",
    healthy: true,
    failed: false,
  }) as const;
const verify = { action: "verify", machine: "one", target } as const;
const trial = {
  ...offer("one"),
  version: target,
  boot: "new",
  last: { at: 1, code: "update_trial", version: target },
} as const;
const installed = {
  ...trial,
  last: { at: 71, code: "update_installed", version: target },
} as const;

test("simultaneous heartbeats elect only one machine and a failure pauses all three", async (t) => {
  const f = await circleFixture(t, { backgroundRuntime: true });
  const ns = f.env.BACKGROUND_RUNNER!;
  async function send(e: RolloutEvent) {
    const r = await ns
      .get(ns.idFromName("agent-rollout"))
      .fetch(rolloutURL, { method: "POST", body: JSON.stringify(e) });
    assert.equal(r.status, 200);
    return r.json<Decision>();
  }
  const machines = ["one", "two", "three"];
  const offers = await Promise.all(machines.map((id) => send(offer(id))));
  assert.equal(offers.filter((r) => r.grant).length, 1);
  const chosen = machines[offers.findIndex((r) => r.grant)];
  const other = machines.find((id) => id !== chosen)!;
  assert.ok(!(await send({ ...verify, machine: other })).grant);
  assert.ok((await send({ ...verify, machine: chosen })).grant);
  assert.ok(!(await send({ ...verify, machine: chosen })).grant);
  assert.equal(
    (await send({ ...trial, machine: chosen })).status.state,
    "trial",
  );
  assert.ok(!(await send(offer(other))).grant);
  const rollback = {
    ...offer(chosen),
    boot: "restored",
    last: { at: 1, code: "update_rolled_back", version: target },
  } as const;
  assert.equal((await send(rollback)).status.reason, "rollback");
  for (const id of machines)
    assert.equal((await send(offer(id))).status.state, "paused");
  assert.ok((await send({ ...offer(other), target: "0.1.0-rc.6" })).grant);
  assert.ok(!(await send(offer(chosen))).grant);
});

test("a healthy new boot must finish the observation window before each handoff", () => {
  let state: Parameters<typeof transition>[0];
  function send(e: RolloutEvent, now: number) {
    const r = transition(state, e, now);
    state = r.state;
    return r.reply;
  }
  assert.ok(!send({ ...offer("one"), healthy: false }, 0).grant);
  assert.ok(!send(verify, 0).grant);
  let time = 0;
  for (const machine of ["one", "two", "three"]) {
    assert.ok(send(offer(machine), time).grant);
    assert.ok(!send({ ...installed, machine }, time + 1).ack);
    assert.ok(send({ ...verify, machine }, time + 2).grant);
    assert.ok(
      !send({ ...offer("four"), target: "0.1.0-rc.6" }, time + 3).grant,
    );
    assert.equal(
      send({ ...trial, machine }, time + 50000).status.state,
      "trial",
    );
    assert.ok(!send({ ...installed, machine }, time + 71000).ack);
    assert.ok(
      !send({ ...installed, machine, boot: "original" }, time + 121000).ack,
    );
    assert.ok(
      !send({ ...installed, machine, healthy: false }, time + 121001).ack,
    );
    assert.ok(!send(offer("four"), time + 121002).grant);
    assert.ok(send({ ...installed, machine }, time + 122000).ack);
    time += 130000;
  }
  assert.ok(send(offer("one"), time).grant);
  assert.ok(send(verify, time + 1000).grant);
  assert.ok(!send(installed, time + 71000).ack);
  send(trial, time + 72000);
  assert.equal(
    send({ ...installed, boot: "unobserved" }, time + 150000).status.reason,
    "health",
  );
  assert.ok(newer("0.1.0-rc.10", target));
  assert.ok(newer("0.1.0", "0.1.0-rc.100"));
  assert.ok(!newer("0.1.0-preview.9", target));
});

test("lost confirmation, staging error and failed runtime never open a slot", () => {
  const initial = transition(undefined, offer("one"), 1).state;
  assert.equal(
    transition(initial, offer("two"), 600001).reply.status.reason,
    "timeout",
  );
  assert.equal(
    transition(
      initial,
      { ...offer("one"), last: { code: "update_stage_failed", at: 2 } },
      2,
    ).reply.status.reason,
    "staging",
  );
  assert.equal(
    transition(initial, { ...offer("one"), failed: true }, 2).reply.status
      .reason,
    "health",
  );
});
