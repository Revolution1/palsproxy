import type { Bindings } from "../types.ts";
import { MachineRepository } from "./machines.ts";
import { AgentCapacityRepository } from "./agent-capacity.ts";
import { PgMachineEnrollment } from "./postgres/machine-enrollment.ts";
export type MachineEnrollmentStore = Pick<
  MachineRepository,
  "pendingEnrollmentMachine" | "recoverEnrollment" | "consumeEnrollment"
> &
  Pick<AgentCapacityRepository, "used">;
export function machineEnrollmentStore(env: Bindings): MachineEnrollmentStore {
  if (env.DATABASE_PROVIDER === "postgres") return new PgMachineEnrollment(env);
  const repo = new MachineRepository(env.DB),
    capacity = new AgentCapacityRepository(env.DB);
  return {
    pendingEnrollmentMachine: repo.pendingEnrollmentMachine.bind(repo),
    recoverEnrollment: repo.recoverEnrollment.bind(repo),
    consumeEnrollment: repo.consumeEnrollment.bind(repo),
    used: capacity.used.bind(capacity),
  };
}
