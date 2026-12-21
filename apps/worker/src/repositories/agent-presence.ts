import { presenceSummary } from "../domain/presence-summary.ts";
import {
  agentPresenceSchema,
  type AgentPresence,
  type MachineHeartbeat,
} from "@palsproxy/contracts";
import { MachineRepository } from "./machines.ts";
import { AppError } from "../services/errors.ts";

// A deferral never excuses a missing listener at a different revision.
const expectedListener = `n.archived_at IS NULL AND n.paused=0
  AND NOT EXISTS(SELECT 1 FROM node_connection_metadata cm WHERE cm.node_id=n.id AND cm.deferred_revision=?)`;

/** Ephemeral current observation, deliberately separate from durable usage batches. */
// Valid assertions select zero rows; only failure attempts ok=0 and aborts
// the batch. Keep no-op DELETE slots so transaction result offsets stay stable.
export class AgentPresenceRepository extends MachineRepository {
  async receive(hash: string, input: unknown, now = Date.now()) {
    const { data, normalized } = prepareAgentPresence(hash, input, now);
    const identity = await this.machineIdentity(hash);
    if (!identity)
      throw new AppError("authentication_required", 401, "机器凭证已失效。");
    const payload = JSON.stringify(normalized),
      summary = presenceSummary(normalized);
    try {
      await this.db.batch([
        // All four assertions read the same pre-write transaction snapshot.
        ...this.assertion(hash, identity.machine_id, data, payload, now),
        this.statement(
          `UPDATE machine_heartbeat_journal SET presence_payload=?,presence_summary=? WHERE machine_id=? AND boot_id=? AND sequence=? AND presence_payload IS NULL`,
          payload,
          JSON.stringify(summary),
          identity.machine_id,
          data.boot_id,
          data.sequence,
        ),
        this.statement(
          `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,0 WHERE NOT EXISTS(SELECT 1 FROM machine_presence_runtime WHERE machine_id=? AND boot_id=? AND sequence=? AND payload=?)`,
          crypto.randomUUID(),
          identity.machine_id,
          data.boot_id,
          data.sequence,
          payload,
        ),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "presence_conflict",
          409,
          "在线快照与当前节点状态不一致。",
        );
      throw error;
    }
    return { ok: true as const };
  }
  assertion(
    hash: string,
    machineId: string,
    data: AgentPresence,
    payload: string,
    now: number,
    prospective?: MachineHeartbeat,
    eligible?: { sql: string; args: (string | number | null)[] },
  ) {
    const guard = crypto.randomUUID();
    return [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,0 WHERE ${eligible ? `EXISTS(${eligible.sql}) AND ` : ""}NOT COALESCE(CASE WHEN ${prospective ? "(? BETWEEN ? AND ?) AND " : ""}(EXISTS(SELECT 1 FROM ${prospective ? "(SELECT id,owner_id,desired_revision,enrollment_state,? AS heartbeat,? AS last_received_at FROM machines)" : "machine_runtime"} m JOIN machine_credentials c ON c.machine_id=m.id JOIN members owner ON owner.id=m.owner_id WHERE c.token_hash=? AND c.revoked_at IS NULL AND m.id=? AND owner.status='active' AND m.enrollment_state='paired' AND m.desired_revision=? AND json_extract(m.heartbeat,'$.applied_revision')=? AND json_extract(m.heartbeat,'$.core_state')='running' AND json_extract(m.heartbeat,'$.boot_id')=? AND json_extract(m.heartbeat,'$.sequence')=? AND m.last_received_at>=? AND m.last_received_at<=?)) AND ((SELECT COUNT(*) FROM node_instances n WHERE n.machine_id=? AND ${expectedListener})=json_array_length(?, '$.nodes') AND NOT EXISTS(
     SELECT 1 FROM json_each(?,'$.nodes') j WHERE NOT EXISTS(
      SELECT 1 FROM node_instances n JOIN node_config_versions v ON v.node_id=n.id WHERE n.machine_id=? AND n.id=json_extract(j.value,'$.node_id') AND ${expectedListener} AND v.sealed=1 AND v.revision=json_extract(j.value,'$.revision') AND v.revision=(SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
      AND (SELECT COUNT(*) FROM node_version_members WHERE node_id=n.id AND revision=v.revision)=json_array_length(j.value,'$.members')
      AND NOT EXISTS(SELECT 1 FROM json_each(j.value,'$.members') u WHERE NOT EXISTS(SELECT 1 FROM node_version_members g JOIN members member ON member.id=g.member_id WHERE g.node_id=n.id AND g.revision=v.revision AND g.member_id=json_extract(u.value,'$.member_id') AND member.status='active'))
     ))) AND (NOT EXISTS(SELECT 1 FROM machine_presence_runtime WHERE machine_id=? AND boot_id=? AND (sequence>? OR (sequence=? AND payload<>?)))) AND (NOT EXISTS(
    SELECT 1 FROM json_each(?,'$.nodes') j WHERE json_type(j.value,'$.certificate.issued_request') IS NOT NULL AND NOT EXISTS(
     SELECT 1 FROM node_certificate_selections s JOIN certificate_deployments d ON d.request_id=s.request_id JOIN certificate_receipts r ON r.request_id=d.request_id JOIN certificate_tasks t ON t.id=d.request_id JOIN certificate_issuance_operations i ON i.request_id=d.request_id
     WHERE s.node_id=json_extract(j.value,'$.node_id') AND d.machine_id=? AND COALESCE(s.member_revision,d.node_revision)=json_extract(j.value,'$.revision')
      AND d.request_id=json_extract(j.value,'$.certificate.issued_request.request_id') AND r.csr_sha256=json_extract(j.value,'$.certificate.issued_request.csr_sha256')
      AND r.fingerprint_sha256=json_extract(j.value,'$.certificate.fingerprint_sha256') AND t.server_name=json_extract(j.value,'$.certificate.server_name')
      AND json_extract(j.value,'$.certificate.reload_state')='loaded'
      AND julianday(json_extract(j.value,'$.certificate.not_before'))=julianday(json_extract(i.receipt_json,'$.certificate.not_before'))
      AND julianday(json_extract(j.value,'$.certificate.not_after'))=julianday(json_extract(i.receipt_json,'$.certificate.not_after'))
    ))) THEN 1 ELSE 0 END,0)`,
        guard,
        ...(eligible?.args ?? []),
        ...(prospective
          ? [
              Date.parse(data.sampled_at),
              now - 90000,
              now,
              JSON.stringify(prospective),
              new Date(now).toISOString(),
            ]
          : []),
        hash,
        machineId,
        data.applied_revision,
        data.applied_revision,
        data.boot_id,
        data.sequence,
        new Date(now - 90000).toISOString(),
        new Date(now).toISOString(),
        machineId,
        data.applied_revision,
        payload,
        payload,
        machineId,
        data.applied_revision,
        machineId,
        data.boot_id,
        data.sequence,
        data.sequence,
        payload,
        payload,
        machineId,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
}

export function prepareAgentPresence(
  hash: string,
  input: unknown,
  now: number,
) {
  const parsed = agentPresenceSchema.safeParse(input);
  if (!parsed.success || !/^[a-f0-9]{64}$/.test(hash) || !Number.isFinite(now))
    throw new AppError("invalid_input", 400, "在线快照无效。");
  const data = parsed.data,
    sampled = Date.parse(data.sampled_at);
  if (sampled > now || now - sampled > 90000)
    throw new AppError("presence_expired", 409, "在线快照已过期。");
  const normalized = {
    ...data,
    nodes: [...data.nodes]
      .sort((a, b) => a.node_id.localeCompare(b.node_id))
      .map((n) => ({
        ...n,
        members: [...n.members].sort((a, b) =>
          a.member_id.localeCompare(b.member_id),
        ),
      })),
  };
  return { data, normalized };
}
