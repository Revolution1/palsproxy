import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { MachinePresenceRepository } from "../repositories/machine-presence.ts";
import { PgMachinePresence } from "../repositories/postgres/machine-presence.ts";
export class MachinePresenceService {
  readonly repo: Pick<MachinePresenceRepository, "list">;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgMachinePresence(env)
        : new MachinePresenceRepository(env.DB);
    this.p = p;
  }
  list(machineId: string, cursor = "", nodeId = "") {
    return this.repo.list(this.p, machineId, cursor, Date.now(), nodeId);
  }
}
