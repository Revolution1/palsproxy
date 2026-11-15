import { PgMachineHistory } from "../repositories/postgres/machine-history.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { PresenceHistoryRepository } from "../repositories/presence-history.ts";
export class PresenceHistoryService {
  readonly repo: Pick<PresenceHistoryRepository, "read">;
  readonly principal: Principal;
  constructor(env: Bindings, principal: Principal) {
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? { read: new PgMachineHistory(env).presence }
        : new PresenceHistoryRepository(env.DB);
    this.principal = principal;
  }
  read(machineId: string, input: unknown) {
    return this.repo.read(this.principal, machineId, input);
  }
}
