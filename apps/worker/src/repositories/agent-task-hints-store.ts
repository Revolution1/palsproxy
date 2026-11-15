import { z } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { AgentTaskHintsRepository } from "./agent-task-hints.ts";
import { AppError } from "../services/errors.ts";
export async function readAgentTaskHints(
  env: Bindings,
  hash: string,
  machine: string,
) {
  if (env.DATABASE_PROVIDER !== "postgres")
    return new AgentTaskHintsRepository(env.DB).read(hash, machine);
  let raw: unknown;
  if (env.PG_IDENTITY_RPC)
    raw = await env.PG_IDENTITY_RPC.call(
      "agent_task_hints",
      { hash, machine },
      z.unknown(),
    );
  else if (env.PG)
    raw = await env.PG.read(
      async (tx) =>
        (
          await tx.first<{ result: unknown }>(
            "SELECT agent_task_hints_v1($1,$2) AS result",
            [hash, machine],
          )
        )?.result,
    );
  else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
  if (
    z.object({ error: z.literal("authentication_required") }).safeParse(raw)
      .success
  )
    throw new AppError("authentication_required", 401, "机器凭证已失效。");
  const result = z
    .object({
      data: z.object({
        certificate_requests: z.boolean(),
        issued_certificates: z.boolean(),
      }),
    })
    .safeParse(raw);
  if (!result.success)
    throw new AppError("database_operation_failed", 503, "任务提示响应无效。");
  return result.data.data;
}
