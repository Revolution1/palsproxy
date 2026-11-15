import { machineConnectionState, type Machine } from "@palsproxy/contracts";
/** Current full-config acknowledgment may be running (other nodes) or stopped (empty fleet). */
export function nodePauseAcknowledged(machine: Machine, now: number) {
  const beat = machine.heartbeat;
  if (machineConnectionState(machine, now) !== "connected" || !beat)
    return false;
  const age = now - Date.parse(beat.sampled_at);
  return (
    Number.isFinite(age) &&
    age >= 0 &&
    age <= 90_000 &&
    beat.applied_revision === machine.desired_revision &&
    (beat.core_state === "running" || beat.core_state === "stopped")
  );
}
