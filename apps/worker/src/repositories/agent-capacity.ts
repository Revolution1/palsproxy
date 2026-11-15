import { CircleRepository } from "./circle.ts";
import { agentSlotsSQL } from "../domain/agent-capacity.ts";
export class AgentCapacityRepository extends CircleRepository {
  async counts() {
    return await this.db
      .prepare(
        `SELECT SUM(CASE WHEN enrollment_state='paired' THEN 1 ELSE 0 END) AS paired,SUM(CASE WHEN enrollment_state='pending' AND EXISTS(SELECT 1 FROM machine_enrollments e WHERE e.machine_id=m.id AND e.consumed_at IS NULL AND e.revoked_at IS NULL AND e.expires_at>unixepoch()) THEN 1 ELSE 0 END) AS reserved FROM machines m JOIN members owner ON owner.id=m.owner_id WHERE owner.status='active'`,
      )
      .first<{ paired: number | null; reserved: number | null }>();
  }
  async overReference() {
    return await this.db
      .prepare(
        `SELECT EXISTS(SELECT 1 FROM machines m WHERE m.enrollment_state='paired' AND ((SELECT COUNT(*) FROM node_instances n WHERE n.machine_id=m.id AND n.archived_at IS NULL)>1 OR EXISTS(SELECT 1 FROM node_instances n JOIN node_config_versions v ON v.node_id=n.id WHERE n.machine_id=m.id AND n.archived_at IS NULL AND v.sealed=1 AND v.revision=(SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1) AND (SELECT COUNT(*) FROM node_version_members g WHERE g.node_id=n.id AND g.revision=v.revision)>4))) AS over`,
      )
      .first<number>("over");
  }
  async used(machine: string, now: number) {
    return this.db
      .prepare(agentSlotsSQL)
      .bind(machine, now)
      .first<number>("used");
  }
}
