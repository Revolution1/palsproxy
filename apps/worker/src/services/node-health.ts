import { PgNodeControl } from "../repositories/postgres/node-control.ts";
import { NodeConfigService } from "./node-configs.ts";
import { usesManagedTLS, z } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { NodeHealthRepository } from "../repositories/node-health.ts";
import { AppError } from "./errors.ts";
export class NodeHealthService {
  readonly repo: Pick<NodeHealthRepository, "read">;
  readonly p: Principal;
  readonly nodes: NodeConfigService;
  constructor(env: Bindings, p: Principal) {
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgNodeControl(env)
        : new NodeHealthRepository(env.DB);
    this.p = p;
    this.nodes = new NodeConfigService(env, p);
  }
  async read(machineId: string, nodeId: string) {
    if (
      !z.uuid().safeParse(machineId).success ||
      !z.uuid().safeParse(nodeId).success
    )
      throw new AppError("invalid_input", 400, "节点 ID 无效。");
    const detail = await this.nodes.get(machineId, nodeId);
    return this.repo.read(this.p, machineId, nodeId, new Date(), {
      revision: detail.node.revision,
      required: usesManagedTLS(detail.node.settings),
    });
  }
}
