import {
  agentPresenceSchema,
  machineCertificatesSchema,
  presenceState,
  type Machine,
  z,
} from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";

export class MachineCertificatesRepository extends CircleRepository {
  async list(p: Principal, machineId: string, now = Date.now()) {
    if (!z.uuid().safeParse(machineId).success)
      throw new AppError("invalid_input", 400, "在线查询参数无效。");
    const guard = crypto.randomUUID();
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
          "SELECT n.id AS node_id,n.name AS node_name,MAX(v.revision) AS revision FROM node_instances n JOIN node_config_versions v ON v.node_id=n.id AND v.sealed=1 WHERE n.machine_id=? AND n.archived_at IS NULL GROUP BY n.id ORDER BY n.id LIMIT 100",
          machineId,
        ),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("not_found", 404, "服务器不存在或不可访问。");
      throw error;
    }
    const raw = result.at(-2)!.results[0] as {
      enrollment_state: Machine["enrollment_state"];
      desired_revision: number;
      last_received_at: string | null;
      heartbeat: string | null;
      payload: string | null;
    };
    const rows = result.at(-1)!.results as Array<{
      node_id: string;
      node_name: string;
      revision: number;
    }>;
    return projectMachineCertificates(machineId, raw, rows, now);
  }
}

export function projectMachineCertificates(machineId: string, raw: { enrollment_state: Machine["enrollment_state"]; desired_revision: number; last_received_at: string | null; heartbeat: string | null; payload: string | null }, rows: Array<{node_id: string; node_name: string; revision: number}>, now = Date.now()) {
    const snapshot = raw.payload
      ? agentPresenceSchema.parse(JSON.parse(raw.payload))
      : null;
    const state = presenceState(
      { ...raw, heartbeat: raw.heartbeat ? JSON.parse(raw.heartbeat) : null },
      snapshot,
      now,
    );

    const items = rows.map((row) => {
      const report = snapshot?.nodes.find(
        (n) => n.node_id === row.node_id && n.revision === row.revision,
      );
      const certificate = report?.certificate ?? null;
      return {
        ...row,
        observation_state: certificate ? state : "unavailable",
        certificate,
        validity: !certificate
          ? "unknown"
          : Date.parse(certificate.not_before) > now
            ? "not_yet_valid"
            : Date.parse(certificate.not_after) <= now
              ? "expired"
              : "valid",
      };
    });
    return machineCertificatesSchema.parse({
      machine_id: machineId,
      sampled_at: snapshot?.sampled_at ?? null,
      observation_state: state,
      valid_until:
        state === "current" && snapshot && raw.last_received_at
          ? new Date(
              Math.min(
                Date.parse(snapshot.sampled_at),
                Date.parse(raw.last_received_at),
              ) + 90000,
            ).toISOString()
          : null,
      items,
    });
}
