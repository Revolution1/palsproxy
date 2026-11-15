import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { Principal } from "../../services/principal.ts";
import type { NodeStateRepository } from "../node-state.ts";
import {
  projectNodeHealth,
  type NodeHealthRepository,
} from "../node-health.ts";
import { AppError } from "../../services/errors.ts";
export class PgNodeControl {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  private async call<T>(
    action: "node_state_set" | "node_health_read",
    principal: Principal,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const payload = { ...input, principal, audit_id: crypto.randomUUID() };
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
              "SELECT node_control_v1($1,$2::jsonb,$3) AS result",
              [action, JSON.stringify(payload), principal.request_id ?? null],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const error = z
      .object({
        error: z.enum(["forbidden", "not_found", "revision_conflict"]),
      })
      .safeParse(raw);
    if (error.success)
      throw new AppError(
        error.data.error,
        error.data.error === "forbidden"
          ? 403
          : error.data.error === "not_found"
            ? 404
            : 409,
        "节点状态或授权已改变。",
      );
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "节点状态响应无效。",
      );
    return parsed.data.data;
  }
  set: NodeStateRepository["set"] = (
    p,
    machine,
    node,
    machineRevision,
    nodeRevision,
    paused,
  ) => {
    if (
      !z.uuid().safeParse(machine).success ||
      !z.uuid().safeParse(node).success ||
      !Number.isSafeInteger(machineRevision) ||
      machineRevision < 1 ||
      machineRevision >= Number.MAX_SAFE_INTEGER
    )
      throw new AppError("invalid_input", 400, "节点状态输入无效。");
    return this.call(
      "node_state_set",
      p,
      {
        machine,
        node,
        machine_revision: machineRevision,
        node_revision: nodeRevision,
        paused,
      },
      z.object({ ok: z.literal(true) }),
    );
  };
  read: NodeHealthRepository["read"] = async (
    p,
    machine,
    node,
    now = new Date(),
    tls,
  ) => {
    const row = await this.call(
      "node_health_read",
      p,
      { machine, node },
      z.object({
        enrollment_state: z.enum(["pending", "paired", "revoked"]),
        desired_revision: z.number(),
        heartbeat: z.string().nullable(),
        last_received_at: z.string().nullable(),
        node_id: z.string(),
        protocol: z.string(),
        paused: z.number(),
        archived_at: z.string().nullable(),
        revision: z.number(),
        payload: z.string().nullable(),
        dns_observation: z.string().nullable(),
        expected_revision: z.number().nullable(),
        expected_ipv4: z.string().nullable(),
        expected_ipv6: z.string().nullable(),
      }),
    );
    return projectNodeHealth(machine, node, row, now, tls);
  };
}
