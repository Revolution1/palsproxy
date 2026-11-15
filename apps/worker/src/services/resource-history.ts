import { PgMachineHistory } from "../repositories/postgres/machine-history.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { ResourceHistoryRepository } from "../repositories/resource-history.ts";
export class ResourceHistoryService {
  readonly env: Bindings;
  readonly principal: Principal;
  constructor(env: Bindings, principal: Principal) {
    this.env = env;
    this.principal = principal;
  }
  read(machineId: string, input: unknown) {
    return (
      this.env.DATABASE_PROVIDER === "postgres"
        ? new PgMachineHistory(this.env)
        : new ResourceHistoryRepository(this.env.DB)
    ).read(this.principal, machineId, input);
  }
}
