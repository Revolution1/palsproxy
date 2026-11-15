import { databaseConfig } from "../../database/config.ts";
import { z, operationsSchema } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { Principal } from "../../services/principal.ts";
import type { OperationsStore } from "../operations-store.ts";
import { AppError } from "../../services/errors.ts";
export class PgOperations implements OperationsStore {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async call<T>(
    action: "operations_list" | "operations_receipt" | "operations_act",
    p: Principal,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const payload = { ...input, principal: p };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        action,
        payload,
        z.unknown(),
        p.request_id,
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT operations_v1($1,$2::jsonb,$3) AS result",
              [action, JSON.stringify(payload), p.request_id ?? null],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const failure = z
      .object({
        error: z.enum(["forbidden", "revision_conflict", "invalid_input"]),
      })
      .safeParse(raw);
    if (failure.success) {
      const code = failure.data.error;
      throw new AppError(
        code,
        code === "forbidden" ? 403 : code === "revision_conflict" ? 409 : 400,
        "任务状态或权限已改变。",
      );
    }
    const result = z.object({ data: schema }).safeParse(raw);
    if (!result.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "任务控制响应无效。",
      );
    return result.data.data;
  }
  list: OperationsStore["list"] = (
    p,
    kind = "",
    cursor = "",
    task_id = "",
    state = "",
  ) =>
    this.call(
      "operations_list",
      p,
      { kind, cursor, task_id, state },
      operationsSchema
        .omit({ components: true })
        .extend({ agents: z.number().int().nonnegative().nullable() }),
    );
  readControlReceipt: OperationsStore["readControlReceipt"] = async (p, id) =>
    (await this.call(
      "operations_receipt",
      p,
      { id },
      z.object({ request_hash: z.string() }).nullable(),
    )) ?? undefined;
  act: OperationsStore["act"] = async (p, kind, id, input, receipt) => {
    await this.call(
      "operations_act",
      p,
      {
        kind,
        id,
        input,
        receipt,
        audit_id: crypto.randomUUID(),
        retention_limit: databaseConfig(this.env).limits.retention_batch_rows,
      },
      z.null(),
    );
  };
}
