import type { Bindings } from "../types.ts";
import type { MachineHeartbeat, AgentPresence } from "@palsproxy/contracts";
import { MachineHeartbeatRepository } from "./machine-heartbeats.ts";
import { PgHeartbeat } from "./postgres/heartbeat.ts";
export type HeartbeatStore = Pick<
  MachineHeartbeatRepository,
  "machineIdentity"
> & {
  receive(
    hash: string,
    report: MachineHeartbeat,
    receivedAt?: string,
    presence?: AgentPresence,
  ): Promise<{ accepted: boolean }>;
};
export function heartbeatStore(env: Bindings): HeartbeatStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgHeartbeat(env)
    : new MachineHeartbeatRepository(env.DB);
}
