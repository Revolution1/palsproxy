import { presenceHistoryQuerySchema } from "@palsproxy/contracts";
import {
  projectPresenceHistory,
  type PresenceHistoryRepository,
} from "../presence-history.ts";
import {
  agentUsageBatchSchema,
  machineTrafficQuerySchema,
  machineTrafficSchema,
  resourceHistoryQuerySchema,
  resourceHistorySchema,
  z,
} from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { Principal } from "../../services/principal.ts";
import type { MachineTrafficRepository } from "../machine-traffic.ts";
import type { ResourceHistoryRepository } from "../resource-history.ts";
import {
  usageSampleOrder,
  maxTrafficSampleGapSeconds,
} from "../../domain/usage-sample-time.ts";
import { trafficSeries } from "../../domain/traffic-series.ts";
import { AppError, historyRangeTooLarge } from "../../services/errors.ts";
export class PgMachineHistory {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  private async call<T>(
    action:
      | "machine_traffic_read"
      | "machine_resource_history"
      | "machine_presence_history"
      | "machine_history_prune",
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
    p?: Principal,
  ): Promise<T> {
    const payload = { ...input, principal: p };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        action,
        payload,
        z.unknown(),
        p?.request_id,
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT machine_history_v1($1,$2::jsonb) AS result",
              [action, JSON.stringify(payload)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const error = z
      .object({
        error: z.enum(["forbidden", "not_found", "traffic_range_too_large"]),
      })
      .safeParse(raw);
    if (error.success) {
      if (error.data.error === "traffic_range_too_large")
        throw historyRangeTooLarge();
      throw new AppError(
        error.data.error,
        error.data.error === "forbidden" ? 403 : 404,
        "服务器或节点不可访问。",
      );
    }
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError("database_operation_failed", 503, "历史响应无效。");
    return parsed.data.data;
  }
  traffic: MachineTrafficRepository["read"] = async (p, machine, input) => {
    const parsed = machineTrafficQuerySchema.safeParse(input);
    if (!parsed.success || !z.uuid().safeParse(machine).success)
      throw new AppError(
        "invalid_input",
        400,
        "请选择节点和最长24小时的时间范围。",
      );
    const q = parsed.data,
      start = usageSampleOrder(
        new Date(
          Date.parse(q.from) - maxTrafficSampleGapSeconds * 1000,
        ).toISOString(),
      );
    const result = await this.call(
      "machine_traffic_read",
      { machine, node: q.node_id, start, end: usageSampleOrder(q.to) },
      z.object({
        boundary: z.string().nullable(),
        batches: z.array(agentUsageBatchSchema),
      }),
      p,
    );
    return machineTrafficSchema.parse({
      machine_id: machine,
      ...q,
      basis: "sample_interval_deltas",
      history_removed_through: result.boundary,
      history_truncated:
        !!result.boundary && usageSampleOrder(q.from) <= result.boundary,
      points: trafficSeries(result.batches).filter(
        (v) =>
          Date.parse(v.sampled_at) >= Date.parse(q.from) &&
          Date.parse(v.sampled_at) < Date.parse(q.to),
      ),
    });
  };
  read: ResourceHistoryRepository["read"] = async (
    p,
    machine,
    input,
    now = Date.now(),
  ) => {
    const parsed = resourceHistoryQuerySchema.safeParse(input);
    if (!parsed.success || !z.uuid().safeParse(machine).success)
      throw new AppError("invalid_input", 400, "资源历史查询无效。");
    const q = parsed.data,
      retained = new Date(now - 86400000).toISOString();
    return this.call(
      "machine_resource_history",
      {
        machine,
        ...q,
        retained,
        lower: new Date(
          Math.max(Date.parse(q.from), Date.parse(retained)),
        ).toISOString(),
      },
      resourceHistorySchema,
      p,
    );
  };
  presence: PresenceHistoryRepository["read"] = async (
    p,
    machine,
    input,
    now = Date.now(),
  ) => {
    const parsed = presenceHistoryQuerySchema.safeParse(input);
    if (!parsed.success || !z.uuid().safeParse(machine).success)
      throw new AppError("invalid_input", 400, "在线历史查询参数无效。");
    const q = parsed.data,
      retained = new Date(now - 86400000).toISOString(),
      lower = Math.max(Date.parse(q.from), Date.parse(retained));
    const rows = await this.call(
      "machine_presence_history",
      {
        machine,
        node: q.node_id,
        received_from: new Date(lower - 91000).toISOString(),
        received_to: new Date(Date.parse(q.to) + 91000).toISOString(),
        sample_from: new Date(lower - 1000).toISOString(),
        sample_to: new Date(Date.parse(q.to) + 1000).toISOString(),
      },
      z.array(
        z.object({
          boot_id: z.string(),
          sequence: z.number(),
          applied_revision: z.number(),
          sampled_at: z.string(),
          online_members: z.number().nullable(),
        }),
      ),
      p,
    );
    return projectPresenceHistory(machine, q, retained, rows);
  };
  prune: ResourceHistoryRepository["prune"] = (now, batchSize = 64) => {
    if (!Number.isSafeInteger(now) || now < 86400000 || now > 8640000000000000)
      throw Error("invalid retention time");
    if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 10000)
      throw Error("invalid cleanup batch size");
    return this.call(
      "machine_history_prune",
      { cutoff: new Date(now - 86400000).toISOString(), batch_size: batchSize },
      z.object({ deleted: z.number().int().nonnegative() }),
    );
  };
}
