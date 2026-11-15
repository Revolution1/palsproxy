import { agentMachineIdentitySQL } from "./agent-access.ts";
import { MachineRepository } from "./machines.ts";
import { AppError } from "../services/errors.ts";

export type StoredNodeConfig = {
  node_id: string;
  revision: number;
  config_ciphertext: string;
  member_ids: string;
  inactive_members: number;
  sharing_managed: number;
  issued_certificate: string | null;
};

export class AgentConfigRepository extends MachineRepository {
  async snapshot(hash: string) {
    if (!/^[a-f0-9]{64}$/.test(hash))
      throw new AppError("authentication_required", 401, "机器凭证无效。");
    const machine = agentMachineIdentitySQL;
    try {
      const result = await this.db.batch([
        this.statement(
          `SELECT id,revision,desired_revision FROM machines WHERE id=(${machine})`,
          hash,
        ),
        this.statement(
          `SELECT v.node_id,v.revision,v.config_ciphertext,n.sharing_managed,
          (SELECT json_object('request_id',r.request_id,'csr_sha256',r.csr_sha256,'fingerprint_sha256',r.fingerprint_sha256) FROM node_certificate_selections s JOIN certificate_deployments d ON d.request_id=s.request_id JOIN certificate_receipts r ON r.request_id=d.request_id WHERE s.node_id=n.id AND d.machine_id=n.machine_id AND COALESCE(s.member_revision,d.node_revision)=v.revision) AS issued_certificate,
          (SELECT json_group_array(member_id) FROM node_version_members WHERE node_id=v.node_id AND revision=v.revision) AS member_ids,
          (SELECT count(*) FROM node_version_members g JOIN members m ON m.id=g.member_id WHERE g.node_id=v.node_id AND g.revision=v.revision AND m.status<>'active') AS inactive_members
          FROM node_instances n JOIN node_config_versions v ON v.node_id=n.id
          WHERE n.machine_id=(${machine}) AND n.archived_at IS NULL AND n.paused=0 AND v.sealed=1
          AND v.revision=(SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
          ORDER BY n.id LIMIT 101`,
          hash,
        ),
      ]);
      const identity = result[0].results[0] as {
        id: string;
        revision: number;
        desired_revision: number;
      };
      if (!identity)
        throw new AppError("authentication_required", 401, "机器凭证已失效。");
      return { ...identity, nodes: result[1].results as StoredNodeConfig[] };
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("authentication_required", 401, "机器凭证已失效。");
      throw error;
    }
  }
}
