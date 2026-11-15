import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import {
  projectMachineFleet,
  type MachineFleetRepository,
} from "../machine-fleet.ts";
import { AppError } from "../../services/errors.ts";
export class PgMachineFleet {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  read: MachineFleetRepository["read"] = async (
    principal,
    now = new Date(),
  ) => {
    const observed = now.toISOString(),
      payload = {
        principal,
        observed,
        month: observed.slice(0, 7) + "-01T00:00:00.000Z",
      };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        "machine_fleet",
        payload,
        z.unknown(),
        principal.request_id,
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT machine_fleet_v1($1::jsonb) AS result",
              [JSON.stringify(payload)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    if (z.object({ error: z.literal("forbidden") }).safeParse(raw).success)
      throw new AppError("forbidden", 403, "服务器读取权限不足。");
    const parsed = z
      .object({
        data: z.object({
          rows: z.array(
            z.object({
              enrollment_state: z.enum(["pending", "paired", "revoked"]),
              desired_revision: z.number(),
              last_received_at: z.string().nullable(),
              heartbeat: z.string().nullable(),
              observation: z.string(),
              online_members: z.string(),
              current_nodes: z.number(),
              paused_nodes: z.number(),
              archived_nodes: z.number(),
            }),
          ),
          upload_bytes: z.string().regex(/^\d+$/),
          download_bytes: z.string().regex(/^\d+$/),
          batch_count: z.number().int().nonnegative(),
        }),
      })
      .safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "服务器汇总响应无效。",
      );
    const v = parsed.data.data;
    return projectMachineFleet(
      v.rows,
      BigInt(v.upload_bytes),
      BigInt(v.download_bytes),
      v.batch_count,
      now,
    );
  };
}
