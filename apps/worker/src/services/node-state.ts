import { PgNodeControl } from "../repositories/postgres/node-control.ts";
import { nodeStateSchema } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { NodeStateRepository } from "../repositories/node-state.ts";
import { AppError } from "./errors.ts";
export class NodeStateService {
  readonly repo: Pick<NodeStateRepository, "set">;
  readonly principal: Principal;
  constructor(env: Bindings, principal: Principal) {
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgNodeControl(env)
        : new NodeStateRepository(env.DB);
    this.principal = principal;
  }
  async set(
    machineId: string,
    nodeId: string,
    revision: number,
    input: unknown,
  ) {
    const parsed = nodeStateSchema.safeParse(input);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "节点状态输入无效。");
    return this.repo.set(
      this.principal,
      machineId,
      nodeId,
      revision,
      parsed.data.node_revision,
      parsed.data.paused,
    );
  }
}
