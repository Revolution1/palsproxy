import { machineUsageCursorSchema, z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import { AppError } from "../../services/errors.ts";
import {
  projectMachinePresence,
  type MachinePresenceRepository,
} from "../machine-presence.ts";

export class PgMachinePresence {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  list: MachinePresenceRepository["list"] = async (
    principal,
    machine,
    cursor = "",
    now = Date.now(),
    nodeId = "",
  ) => {
    if (
      !z.uuid().safeParse(machine).success ||
      (nodeId && !z.uuid().safeParse(nodeId).success) ||
      (cursor && !machineUsageCursorSchema.safeParse(cursor).success)
    )
      throw new AppError("invalid_input", 400, "在线查询参数无效。");
    const [node, member] = cursor ? cursor.split("/") : ["", ""];
    const input = { principal, machine, node, member, node_id: nodeId };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        "machine_presence_read",
        input,
        z.unknown(),
        principal.request_id,
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT machine_presence_read_v1($1::jsonb) AS result",
              [JSON.stringify(input)],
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
    const parsed = z
      .object({
        data: z.object({
          runtime: z.object({
            enrollment_state: z.enum(["pending", "paired", "revoked"]),
            desired_revision: z.number(),
            last_received_at: z.string().nullable(),
            heartbeat: z.string().nullable(),
            payload: z.string().nullable(),
          }),
          rows: z.array(
            z.object({
              node_id: z.string(),
              node_name: z.string(),
              member_id: z.string(),
              display_name: z.string(),
              active_ips: z.number(),
            }),
          ),
        }),
      })
      .safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "在线状态响应无效。",
      );
    return projectMachinePresence(
      machine,
      parsed.data.data.runtime,
      parsed.data.data.rows,
      now,
    );
  };
}
