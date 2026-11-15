import type { Machine } from "@palsproxy/contracts";
import { machineSetupState } from "./setup-model.ts";
import { nodePauseAcknowledged } from "./node-state-model.ts";
export function machineInventoryState(machine: Machine, now: number) {
  const state = machineSetupState(machine, now);
  if (
    state === "waiting" &&
    machine.node_counts &&
    machine.node_counts.current === machine.node_counts.paused &&
    nodePauseAcknowledged(machine, now)
  )
    return "idle";
  return state;
}
