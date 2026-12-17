import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { MachineUsageRepository } from "../repositories/machine-usage.ts";
import { PgMachineUsage } from "../repositories/postgres/machine-usage.ts";
import { TrafficRepository } from "../repositories/traffic.ts";
import { readTraffic } from "./traffic.ts";
export class MachineUsageService {
  readonly env: Bindings;
  traffic(query: Record<string, string | undefined>) {
    return readTraffic(
      this.env.DATABASE_PROVIDER === "postgres"
        ? new PgMachineUsage(this.env)
        : new TrafficRepository(this.env.DB),
      this.p,
      query,
    );
  }
  readonly repo: Pick<MachineUsageRepository, "list" | "summary">;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgMachineUsage(env)
        : new MachineUsageRepository(env.DB);
    this.p = p;
  }
  summary(machineId: string) {
    return this.repo.summary(this.p, machineId);
  }
  list(machineId: string, cursor = "", nodeId = "") {
    return this.repo.list(this.p, machineId, cursor, nodeId);
  }
}
