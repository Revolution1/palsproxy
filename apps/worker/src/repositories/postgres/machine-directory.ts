import { machineSchema, z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { MachineRepository } from "../machines.ts";
import { machineCertificateSummary } from "../machine-certificate-summary.ts";
import { AppError } from "../../services/errors.ts";
export class PgMachineDirectory {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  list: MachineRepository["list"] = async (
    p,
    cursor = "",
    id,
    filters = {},
    now = Date.now(),
  ) => {
    const payload = {
      principal: p,
      cursor,
      id,
      filters,
      observed: new Date(now).toISOString(),
      stale: new Date(now - 90000).toISOString(),
    };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        "machine_directory",
        payload,
        z.unknown(),
        p.request_id,
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT machine_directory_v1($1::jsonb) AS result",
              [JSON.stringify(payload)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    if (z.object({ error: z.literal("forbidden") }).safeParse(raw).success)
      throw new AppError("forbidden", 403, "服务器读取权限不足。");
    const parsed = z
      .object({
        data: z.array(
          z
            .object({
              summary_nodes: z.string(),
              summary_snapshot: z.string().nullable(),
              heartbeat: z.string().nullable(),
              record: z.unknown(),
            })
            .passthrough(),
        ),
      })
      .safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "服务器列表响应无效。",
      );
    return parsed.data.data.map(
      ({ summary_nodes, summary_snapshot, ...row }) => {
        const machine = machineSchema.parse({
          ...row,
          record:
            typeof row.record === "string"
              ? JSON.parse(row.record)
              : row.record,
          heartbeat: row.heartbeat === null ? null : JSON.parse(row.heartbeat),
        });
        return {
          ...machine,
          certificate_summary: machineCertificateSummary(
            machine,
            summary_nodes,
            summary_snapshot,
            now,
          ),
        };
      },
    );
  };
}
