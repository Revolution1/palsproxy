import { databaseLimitsSchema } from "../database/config.ts";
import type { Database } from "../database/port.ts";
import { z } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { AppError } from "../services/errors.ts";
import { CircleRepository } from "./circle.ts";
/** Metadata only: never persist script text, parameters, nodes, results or exception messages. */
export class ScriptExecutionRepository extends CircleRepository {
  readonly cleanupRows: number;
  constructor(
    db: Database | undefined,
    cleanupRows = databaseLimitsSchema.parse({}).retention_batch_rows,
  ) {
    super(db);
    this.cleanupRows =
      databaseLimitsSchema.shape.retention_batch_rows.parse(cleanupRows);
  }
  async start() {
    const id = crypto.randomUUID();
    await this.db.batch([
      this.statement(
        "DELETE FROM script_execution_runs WHERE id IN (SELECT id FROM script_execution_runs WHERE started_at < unixepoch()-604800 ORDER BY started_at,id LIMIT ?)",
        this.cleanupRows,
      ),
      this.statement(
        "INSERT INTO script_execution_runs(id,started_at,state) VALUES(?,unixepoch(),'running')",
        id,
      ),
    ]);
    return id;
  }
  async finish(id: string, failed: boolean) {
    await this.statement(
      "UPDATE script_execution_runs SET state=?,finished_at=unixepoch(),error_code=? WHERE id=? AND state='running'",
      failed ? "failed" : "succeeded",
      failed ? "script_execution_failed" : null,
      id,
    ).run();
  }
}

export function scriptExecutionStore(
  env: Bindings,
): Pick<ScriptExecutionRepository, "start" | "finish"> {
  let cleanupRows: number;
  try {
    cleanupRows = databaseLimitsSchema.parse(
      JSON.parse(env.DATABASE_LIMITS_JSON ?? "{}"),
    ).retention_batch_rows;
  } catch {
    throw new AppError(
      "database_configuration_invalid",
      503,
      "数据库部署参数无效。",
    );
  }
  if (env.DATABASE_PROVIDER !== "postgres")
    return new ScriptExecutionRepository(env.DB, cleanupRows);
  const call = async (
    action: "script_execution_start" | "script_execution_finish",
    input: Record<string, unknown>,
  ) => {
    let raw: unknown;
    if (env.PG_IDENTITY_RPC)
      raw = await env.PG_IDENTITY_RPC.call(action, input, z.unknown());
    else if (env.PG)
      raw = await env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT script_execution_v1($1,$2::jsonb) AS result",
              [action, JSON.stringify(input)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "执行记录存储不可用。");
    if (!z.object({ data: z.null() }).safeParse(raw).success)
      throw new AppError(
        "database_operation_failed",
        503,
        "执行记录响应无效。",
      );
  };
  return {
    async start() {
      const id = crypto.randomUUID();
      await call("script_execution_start", { id, cleanup_rows: cleanupRows });
      return id;
    },
    async finish(id: string, failed: boolean) {
      await call("script_execution_finish", { id, failed });
    },
  };
}
