import test from "node:test";
import assert from "node:assert/strict";
import { machineHeartbeatSchema, machineConnectionState } from "@palsproxy/contracts";

test("machine reports cannot choose an identity or send unbounded diagnostics", () => {
  const heartbeat = { boot_id: crypto.randomUUID(), sequence: 1, sampled_at: "2026-10-31T00:00:00Z", agent_version: "0.1.0-dev", applied_revision: 0, core_state: "not_configured" };
  assert.equal(machineHeartbeatSchema.safeParse(heartbeat).success, true);
  const entry = { at: 1793404800, code: "listener_start_failed", revision: 7 };
  for (const logs of [Array(13).fill(entry), [{ ...entry, message: "private data" }],
    [{ ...entry, at: -1 }], [{ ...entry, code: "unknown" }], [{ ...entry, status: "secret" }]]) {
    assert.equal(machineHeartbeatSchema.safeParse({ ...heartbeat, logs }).success, false);
  }
  for (const extra of [{ machine_id: crypto.randomUUID() }, { owner_id: crypto.randomUUID() }, { token: "secret" }, { logs: "private configuration" }, { sequence: -1 }, { sequence: Number.MAX_SAFE_INTEGER + 1 }, { core_state: "healthy" }, { sampled_at: "yesterday" }]) {
    assert.equal(machineHeartbeatSchema.safeParse({ ...heartbeat, ...extra }).success, false);
  }
});

test("control freshness uses server receipt time and never calls stale nodes stopped", () => {
  const now = Date.parse("2026-10-31T00:02:00Z");
  const state = (seconds: number) => machineConnectionState({ enrollment_state: "paired", last_received_at: new Date(now - seconds * 1000).toISOString() }, now);
  assert.equal(state(90), "connected");
  assert.equal(state(91), "stale");
  assert.equal(state(-1), "unknown");
  assert.equal(machineConnectionState({ enrollment_state: "paired", last_received_at: null }, now), "unknown");
  assert.equal(machineConnectionState({ enrollment_state: "revoked", last_received_at: new Date(now).toISOString() }, now), "revoked");
});
