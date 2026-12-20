import type { Principal } from "../services/principal.ts";
import type { Bindings } from "../types.ts";
import { MachineRepository } from "./machines.ts";
import { PgMachineMutations } from "./postgres/machine-mutations.ts";
export type MachineMutationStore = Pick<
  MachineRepository,
  | "rename"
  | "setRecord"
  | "calibrate"
  | "deleteImpact"
  | "changeConnection"
  | "revokeMachine"
  | "create"
  | "issueEnrollment"
  | "receipt"
  | "readReceipt"
  | "cleanReceipts"
>;
export function machineMutationStore(
  env: Bindings,
  p: Principal,
): MachineMutationStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgMachineMutations(env, p)
    : new MachineRepository(env.DB);
}
