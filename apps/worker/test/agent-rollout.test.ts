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

test("warming up delays new grants and a resume cannot bypass a trial or a rollback", () => {
  assert.ok(
    !transition(undefined, { ...offer("one"), warming: true }, 1).reply.grant,
  );
  const active = transition(undefined, offer("one"), 2).state;
  const verified = transition(active, verify, 3).state;
  const inTrial = transition(verified, trial, 4).state;
  const resume = {
    action: "resume",
    target,
    machine: "",
    paused_at: 5,
  } as const;
  for (const failed of [
    { ...offer("one"), failed: true },
    {
      ...offer("one"),
      last: { code: "update_rolled_back", version: target, at: 5 },
    },
    {
      ...offer("one"),
      last: { code: "update_stage_failed", version: target, at: 5 },
    },
  ] as const) {
    const paused = transition(inTrial, failed, 5).state;
    assert.ok(paused.reason);
    assert.ok(!transition(paused, resume, 6).reply.resumed);
    assert.ok(!transition(paused, offer("two"), 7).reply.grant);
  }
});

test("only a manager can resume the observed pause, and only the failed server retries", async (t) => {
  const f = await circleFixture(t, {
    backgroundRuntime: true,
    bundledAgentVersion: target,
  });
  const ns = f.env.BACKGROUND_RUNNER!;
  const send = async (e: RolloutEvent) =>
    (
      await ns
        .get(ns.idFromName("agent-rollout"))
        .fetch(rolloutURL, { method: "POST", body: JSON.stringify(e) })
    ).json<Decision>();
  const path = "/admin/agent-rollout";
  assert.ok((await send(offer("one"))).grant);
  const failure = {
    ...offer("one"),
    last: {
      at: 123,
      code: "update_stage_failed",
      version: target,
      detail: "checksum",
    },
  } as const;
  assert.equal((await send(failure)).status.reason, "staging");
  assert.equal((await f.request(path, "alice")).status, 403);
  const status = await (await f.request(path, "admin")).json();
  assert.equal(status.detail, "checksum");
  assert.equal(status.target, target);
  assert.ok(status.paused_at > 0);
  const input = { target, paused_at: status.paused_at };
  const resume = (who: string, body = input) =>
    f.request(path + "/resume", who, "POST", body);
  assert.equal((await resume("bob")).status, 403);
  assert.equal(
    (await resume("admin", { ...input, target: "0.1.2" })).status,
    409,
  );
  assert.equal((await resume("owner", { ...input, paused_at: 0 })).status, 409);
  assert.ok(!(await send(offer("two"))).grant);
  const key = await f.createKey("admin");
  assert.equal((await resume(key.token)).status, 200);
  assert.equal((await resume("owner")).status, 409);
  assert.ok(!(await send(offer("two"))).grant);
  assert.ok((await send(failure)).grant);
  assert.ok((await send(failure)).grant);
  assert.ok((await send(verify)).grant);
  assert.equal((await send(trial)).status.state, "trial");
  assert.ok(!(await send(offer("two"))).grant);
});
