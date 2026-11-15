import { CircleRepository } from "./circle.ts";
import { agentMachineIdentitySQL } from "./agent-access.ts";
import { AppError } from "../services/errors.ts";
export class AgentTaskHintsRepository extends CircleRepository {
  async read(hash: string, machine: string) {
    const row = await this.statement(
      `SELECT
   EXISTS(SELECT 1 FROM node_instances n CROSS JOIN certificate_tasks c INDEXED BY certificate_task_active_node ON c.node_id=n.id WHERE n.machine_id=m.id AND c.machine_id=m.id AND c.completed_at IS NULL AND c.state<>'cancelled' AND c.state='awaiting_csr') AS certificate_requests,
   EXISTS(SELECT 1 FROM node_instances n CROSS JOIN certificate_tasks c INDEXED BY certificate_task_active_node ON c.node_id=n.id JOIN certificate_issuance_operations i ON i.request_id=c.id WHERE n.machine_id=m.id AND c.machine_id=m.id AND c.completed_at IS NULL AND c.state<>'cancelled' AND c.state='csr_ready' AND i.state='issued' AND NOT EXISTS(SELECT 1 FROM certificate_receipts r WHERE r.request_id=c.id)) AS issued_certificates
   FROM machines m WHERE m.id=? AND m.id=(${agentMachineIdentitySQL})`,
      machine,
      hash,
    ).first<{
      certificate_requests: number;
      issued_certificates: number;
    }>();
    if (!row)
      throw new AppError("authentication_required", 401, "机器凭证已失效。");
    return {
      certificate_requests: !!row.certificate_requests,
      issued_certificates: !!row.issued_certificates,
    };
  }
}
