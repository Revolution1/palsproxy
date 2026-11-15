import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import { AppError } from "../../services/errors.ts";
const stats = z.object({
  paired: z.number().int().nonnegative(),
  reserved: z.number().int().nonnegative(),
  over: z.boolean(),
});
export async function pgAgentCapacity(env: Bindings) {
  let raw: unknown;
  if (env.PG_IDENTITY_RPC)
    raw = await env.PG_IDENTITY_RPC.call("machine_capacity", {}, z.unknown());
  else if (env.PG)
    raw = await env.PG.read(
      async (tx) =>
        (
          await tx.first<{ result: unknown }>(
            "SELECT machine_capacity_v1() AS result",
          )
        )?.result,
    );
  else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
  const parsed = z.object({ data: stats }).safeParse(raw);
  if (!parsed.success)
    throw new AppError("database_operation_failed", 503, "容量统计响应无效。");
  return parsed.data.data;
}
