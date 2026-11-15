import { AgentPresenceRepository } from "./agent-presence.ts";
import { agentPresenceSchema, type AgentPresence } from "@palsproxy/contracts";
import { presenceSummary } from "../domain/presence-summary.ts";
import { MachineRepository } from "./machines.ts";
import {
  z,
  machineHeartbeatSchema,
  type MachineHeartbeat,
} from "@palsproxy/contracts";
import { agentMachineIdentitySQL } from "./agent-access.ts";
import { AppError } from "../services/errors.ts";
// The D1 transaction reads authority and conditionally appends. It never writes
// temporary assertion rows or a second latest-state/history copy.
export class MachineHeartbeatRepository extends MachineRepository {
  async receive(
    tokenHash: string,
    input: MachineHeartbeat,
    receivedAt = new Date().toISOString(),
    presence?: AgentPresence,
  ) {
    const report = machineHeartbeatSchema.parse(input);
    if (
      !/^[a-f0-9]{64}$/.test(tokenHash) ||
      !z.iso.datetime({ offset: true }).safeParse(receivedAt).success
    )
      throw new AppError("invalid_input", 400, "心跳参数无效。");
    receivedAt = new Date(receivedAt).toISOString();
    const admission = `FROM machine_runtime m JOIN machine_heartbeat_boots b ON b.machine_id=m.id AND b.boot_id=?
 WHERE m.id=(${agentMachineIdentitySQL}) AND b.generation=(SELECT MAX(generation) FROM machine_heartbeat_boots WHERE machine_id=m.id)
 AND (m.last_received_at IS NULL OR m.last_received_at<=?)
 AND ?>MAX(0,CASE WHEN json_extract(m.heartbeat,'$.boot_id')=b.boot_id THEN COALESCE(json_extract(m.heartbeat,'$.sequence'),0) ELSE 0 END)`;
    const admissionArgs = [
      report.boot_id,
      tokenHash,
      receivedAt,
      report.sequence,
    ];
    const parsed = presence ? agentPresenceSchema.parse(presence) : undefined;
    const normalized = parsed
      ? {
          ...parsed,
          nodes: [...parsed.nodes]
            .sort((a, b) => a.node_id.localeCompare(b.node_id))
            .map((n) => ({
              ...n,
              members: [...n.members].sort((a, b) =>
                a.member_id.localeCompare(b.member_id),
              ),
            })),
        }
      : undefined;
    const presencePayload = normalized ? JSON.stringify(normalized) : null;
    const identity = presence ? await this.machineIdentity(tokenHash) : null;
    if (presence && !identity)
      throw new AppError("authentication_required", 401, "机器凭证已失效。");
    try {
      const result = await this.db.batch([
        this.statement(agentMachineIdentitySQL, tokenHash),
        this.statement(
          `INSERT INTO machine_heartbeat_boots(machine_id,boot_id,generation) SELECT m.id,?,COALESCE((SELECT MAX(generation) FROM machine_heartbeat_boots WHERE machine_id=m.id),0)+1 FROM machine_runtime m WHERE m.id=(${agentMachineIdentitySQL}) AND (m.last_received_at IS NULL OR m.last_received_at<=?) AND NOT EXISTS(SELECT 1 FROM machine_heartbeat_boots WHERE machine_id=m.id AND boot_id=?)`,
          report.boot_id,
          tokenHash,
          receivedAt,
          report.boot_id,
        ),
        ...(normalized
          ? new AgentPresenceRepository(this.db).assertion(
              tokenHash,
              identity!.machine_id,
              normalized,
              presencePayload!,
              Date.parse(receivedAt),
              report,
              { sql: `SELECT 1 ${admission}`, args: admissionArgs },
            )
          : []),
        this.statement(
          `INSERT INTO machine_heartbeat_journal(machine_id,received_at,generation,sequence,boot_id,payload,presence_payload,presence_summary)
 SELECT m.id,?,b.generation,?,?,?,?,? ${admission}`,
          receivedAt,
          report.sequence,
          report.boot_id,
          JSON.stringify(report),
          presencePayload,
          normalized ? JSON.stringify(presenceSummary(normalized)) : null,
          ...admissionArgs,
        ),
        this.statement("SELECT changes() AS accepted"),
      ]);
      if (!result[0].results.length)
        throw new AppError("authentication_required", 401, "机器身份已失效。");
      return {
        accepted:
          (result.at(-1)!.results[0] as { accepted: number }).accepted === 1,
      };
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "presence_conflict",
          409,
          "在线快照与当前节点状态不一致。",
        );
      throw error;
    }
  }
}
