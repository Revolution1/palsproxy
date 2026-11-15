import { PgMachineHistory } from "../repositories/postgres/machine-history.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { MachineTrafficRepository } from "../repositories/machine-traffic.ts";
export class MachineTrafficService {
  readonly repo: Pick<MachineTrafficRepository, "read">;
  readonly principal: Principal;
  constructor(env: Bindings, principal: Principal) {
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? { read: new PgMachineHistory(env).traffic }
        : new MachineTrafficRepository(env.DB);
    this.principal = principal;
  }
  read(machineId: string, input: unknown) {
    return this.repo.read(this.principal, machineId, input);
  }
}
