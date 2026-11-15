import { digest } from "./setup.ts";
import {
  operationsFilterSchema,
  operationsSchema,
  type operationActionSchema,
  type z,
} from "@palsproxy/contracts";
import { operationsStore } from "../repositories/operations-store.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { AppError } from "./errors.ts";
export class OperationsService {
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  async list(query: unknown) {
    const f = operationsFilterSchema.safeParse(query);
    if (!f.success) throw new AppError("invalid_input", 400, "任务筛选无效。");
    const { agents, ...result } = await operationsStore(this.env).list(
      this.p,
      f.data.kind,
      f.data.cursor,
      f.data.task_id,
      f.data.state,
    );
    return operationsSchema.parse({
      ...result,
      components: {
        fetcher: true,
        scripts: !!this.env.RECIPE_RUNNER,
        generation: "scheduled",
        agents,
      },
    });
  }
  async act(
    kind: string,
    id: string,
    input: z.infer<typeof operationActionSchema>,
    key?: string,
  ) {
    if (!key || !/^[A-Za-z0-9_-]{16,128}$/.test(key))
      throw new AppError(
        "idempotency_key_required",
        400,
        "请提供幂等请求标识。",
      );
    const repo = operationsStore(this.env),
      receipt = {
        id: await digest(
          JSON.stringify([this.p.id, this.p.kind, this.p.hash, kind, id, key]),
        ),
        hash: await digest(JSON.stringify(input)),
      };
    const replay = async () => {
      const previous = await repo.readControlReceipt(this.p, receipt.id);
      if (previous && previous.request_hash !== receipt.hash)
        throw new AppError(
          "idempotency_conflict",
          409,
          "同一请求标识不能用于不同操作。",
        );
      return !!previous;
    };
    if (await replay()) return { ok: true as const };
    try {
      await repo.act(this.p, kind, id, input, receipt);
    } catch (error) {
      if (!(await replay())) throw error;
    }
    return { ok: true as const };
  }
}
