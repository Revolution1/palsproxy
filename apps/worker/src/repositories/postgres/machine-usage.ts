import {
  machineUsageSchema,
  machineUsageSummarySchema,
  machineUsageCursorSchema,
  z,
} from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { Principal } from "../../services/principal.ts";
import type { MachineUsageRepository } from "../machine-usage.ts";
import { AppError } from "../../services/errors.ts";
import { trafficRows, type WindowInput } from "../traffic.ts";
export class PgMachineUsage {
  read(p: Principal, input: WindowInput) {
    return this.call("traffic_read", p, input, trafficRows);
  }
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  private async call<T>(
    action: "traffic_read" | "machine_usage_list" | "machine_usage_summary",
    principal: Principal,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const payload = { ...input, principal };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        action,
        payload,
        z.unknown(),
        principal.request_id,
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              action === "traffic_read"
                ? "SELECT traffic_read_v1($1::jsonb) AS result"
                : "SELECT machine_usage_v1($1,$2::jsonb) AS result",
              action === "traffic_read"
                ? [JSON.stringify(payload)]
                : [action, JSON.stringify(payload)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const error = z
      .object({ error: z.enum(["forbidden", "not_found"]) })
      .safeParse(raw);
    if (error.success)
      throw new AppError(
        error.data.error,
        error.data.error === "forbidden" ? 403 : 404,
        "服务器不存在或不可访问。",
      );
    const result = z.object({ data: schema }).safeParse(raw);
    if (!result.success)
      throw new AppError("database_operation_failed", 503, "用量响应无效。");
    return result.data.data;
  }
  list: MachineUsageRepository["list"] = (
    p,
    machine,
    cursor = "",
    nodeId = "",
  ) => {
    if (
      !z.uuid().safeParse(machine).success ||
      (nodeId && !z.uuid().safeParse(nodeId).success) ||
      (cursor && !machineUsageCursorSchema.safeParse(cursor).success)
    )
      throw new AppError("invalid_input", 400, "用量查询参数无效。");
    const [node, member] = cursor ? cursor.split("/") : ["", ""];
    return this.call(
      "machine_usage_list",
      p,
      { machine, node, member, node_id: nodeId },
      machineUsageSchema,
    );
  };
  summary: MachineUsageRepository["summary"] = (
    p,
    machine,
    now = new Date(),
  ) => {
    if (!z.uuid().safeParse(machine).success || !Number.isFinite(now.getTime()))
      throw new AppError("invalid_input", 400, "用量查询参数无效。");
    const observed = now.toISOString();
    return this.call(
      "machine_usage_summary",
      p,
      {
        machine,
        observed,
        day: observed.slice(0, 10) + "T00:00:00.000Z",
        month: observed.slice(0, 7) + "-01T00:00:00.000Z",
      },
      machineUsageSummarySchema,
    );
  };
}
