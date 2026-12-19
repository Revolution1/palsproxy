import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { MachineUsageRepository } from "../repositories/machine-usage.ts";
import { PgMachineUsage } from "../repositories/postgres/machine-usage.ts";
import { TrafficRepository } from "../repositories/traffic.ts";
import { readTraffic } from "./traffic.ts";
import { readAccessUsage } from "../repositories/subscription-access.ts";
import { reference } from "./subscription-access.ts";
export class MachineUsageService {
  readonly env: Bindings;
  async traffic(query: Record<string, string | undefined>) {
    const result = await readTraffic(
      this.env.DATABASE_PROVIDER === "postgres"
        ? new PgMachineUsage(this.env)
        : new TrafficRepository(this.env.DB),
      this.p,
      query,
    );
    const item = result.items[0];
    // Each managed source is its machine. Never include details in compact lists.
    const machine = query.machine_id ?? query.source_id;
    if (machine && item?.owner) {
      const usage = await readAccessUsage(this.env, this.p, null, machine);
      item.subscriptions = await Promise.all(
        usage
          .filter((r) => BigInt(r.up) + BigInt(r.down) > 0n)
          .map(async (r) => ({
            node: r.node_id,
            node_name: r.node_name ?? "",
            member: r.member_id,
            display: r.display ?? "",
            name: r.name,
            reference: await reference(r),
            lifetime: { up: r.up, down: r.down },
            day: { up: r.day_up, down: r.day_down },
            month: { up: r.month_up, down: r.month_down },
          })),
      );
    }
    return result;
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
