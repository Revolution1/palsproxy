import {
  agentPresenceSchema,
  machinePresenceSchema,
  machineUsageCursorSchema,
  presenceState,
  type Machine,
  z,
} from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";

export class MachinePresenceRepository extends CircleRepository {
  async list(
    p: Principal,
    machineId: string,
    cursor = "",
    now = Date.now(),
    nodeId = "",
  ) {
    if (
      (nodeId && !z.uuid().safeParse(nodeId).success) ||
      !z.uuid().safeParse(machineId).success ||
      (cursor && !machineUsageCursorSchema.safeParse(cursor).success)
    )
      throw new AppError("invalid_input", 400, "在线查询参数无效。");
    const guard = crypto.randomUUID(),
      [node, member] = cursor ? cursor.split("/") : ["", ""];
    const key =
      p.kind === "key"
        ? "AND EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='machines:read') AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.machines.existing_ids') WHERE value=m.id))"
        : "";
    let result;
    try {
      result = await this.db.batch([
        ...this.principalGuard(p),
        this.statement(
          `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machine_runtime m WHERE m.id=? AND m.owner_id=? ${key}) THEN 1 ELSE 0 END`,
          guard,
          machineId,
          p.id,
          ...(p.kind === "key" ? [p.hash] : []),
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        this.statement(
          `SELECT m.enrollment_state,m.desired_revision,m.last_received_at,m.heartbeat,s.payload FROM machine_runtime m LEFT JOIN machine_presence_runtime s ON s.machine_id=m.id WHERE m.id=?`,
          machineId,
        ),
        this.statement(
          `SELECT n.id AS node_id,n.name AS node_name,u.id AS member_id,u.display_name,json_extract(j.value,'$.active_ips') AS active_ips
    FROM machine_presence_runtime s,json_each(s.payload,'$.nodes') v,json_each(v.value,'$.members') j
    JOIN node_instances n ON n.id=json_extract(v.value,'$.node_id') AND n.machine_id=s.machine_id AND n.archived_at IS NULL
    JOIN members u ON u.id=json_extract(j.value,'$.member_id') AND u.status='active'
    WHERE s.machine_id=? AND (?='' OR n.id=?) AND (n.id>? OR (n.id=? AND u.id>?))
    AND EXISTS(SELECT 1 FROM node_version_members g WHERE g.node_id=n.id AND g.member_id=u.id AND g.revision=json_extract(v.value,'$.revision'))
    ORDER BY n.id,u.id LIMIT 51`,
          machineId,
          nodeId,
          nodeId,
          node,
          node,
          member,
        ),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("not_found", 404, "服务器不存在或不可访问。");
      throw error;
    }
    return projectMachinePresence(
      machineId,
      result.at(-2)!.results[0] as PresenceRuntime,
      result.at(-1)!.results as PresenceRow[],
      now,
    );
  }
}
export type PresenceRuntime = {
  enrollment_state: Machine["enrollment_state"];
  desired_revision: number;
  last_received_at: string | null;
  heartbeat: string | null;
  payload: string | null;
};
export type PresenceRow = {
  node_id: string;
  node_name: string;
  member_id: string;
  display_name: string;
  active_ips: number;
};
export function projectMachinePresence(
  machineId: string,
  raw: PresenceRuntime,
  inputRows: PresenceRow[],
  now: number,
) {
  const snapshot = raw.payload
    ? agentPresenceSchema.parse(JSON.parse(raw.payload))
    : null;
  const state = presenceState(
    { ...raw, heartbeat: raw.heartbeat ? JSON.parse(raw.heartbeat) : null },
    snapshot,
    now,
  );
  const rows = state === "current" ? inputRows : [];
  return machinePresenceSchema.parse({
    machine_id: machineId,
    state,
    sampled_at: snapshot?.sampled_at ?? null,
    valid_until:
      state === "current" && snapshot && raw.last_received_at
        ? new Date(
            Math.min(
              Date.parse(snapshot.sampled_at),
              Date.parse(raw.last_received_at),
            ) + 90000,
          ).toISOString()
        : null,
    coverage: "core_excludes_loopback",
    items: rows.slice(0, 50),
    next_cursor:
      rows.length > 50 ? rows[49].node_id + "/" + rows[49].member_id : null,
  });
}
