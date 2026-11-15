import { AppError } from "../services/errors.ts";
import { CertificateWorkflowsRepository } from "./certificate-workflows.ts";
import { certificateTaskJoins } from "./certificate-task-access.ts";
import { machineDNSAccess } from "./machine-dns-access.ts";
import { workflowCleanupTask } from "./certificate-workflow-guard.ts";
import type { Principal } from "../services/principal.ts";
import type {
  CertificateWorkflowAuthority,
  CertificateWorkflowBinding,
} from "../domain/certificate-workflow.ts";
const settled = `NOT EXISTS(SELECT 1 FROM certificate_orders WHERE request_id=w.request_id AND state='submitted')
 AND NOT EXISTS(SELECT 1 FROM certificate_txt_operations WHERE request_id=w.request_id AND state NOT IN ('prepared','cleaned','not_required'))
 AND NOT EXISTS(SELECT 1 FROM certificate_challenge_operations WHERE request_id=w.request_id AND state IN ('submitted','accepted'))
 AND NOT EXISTS(SELECT 1 FROM certificate_issuance_operations WHERE request_id=w.request_id AND state='submitted')
 AND NOT EXISTS(SELECT 1 FROM certificate_deployments WHERE request_id=w.request_id)`;
export class CertificateWorkflowCancellationRepository extends CertificateWorkflowsRepository {
  async request(
    p: Principal,
    machine: string,
    node: string,
    id: string,
    revision: number,
  ) {
    await this.read(p, machine, node, id, true);
    await this.write(p, "node.certificate_cancellation_requested", id, [
      this.statement(
        `UPDATE certificate_workflows AS w SET state='cancel_requested',stage='cleanup',cancel_requested_at=coalesce(cancel_requested_at,unixepoch()),cleanup_until=coalesce(cleanup_until,unixepoch()+86400),revision=revision+1,attempts=0,last_error=NULL,lease_token=NULL,lease_until=NULL,next_run_at=unixepoch(),updated_at=unixepoch()
   WHERE w.request_id=? AND w.revision=? AND w.state IN ('active','attention') AND NOT EXISTS(SELECT 1 FROM certificate_deployments WHERE request_id=w.request_id)
   AND EXISTS(SELECT 1 ${certificateTaskJoins} WHERE c.id=w.request_id AND c.machine_id=? AND c.node_id=? AND c.owner_id=? AND c.completed_at IS NULL AND c.state<>'cancelled' AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id ${machineDNSAccess(p, true)})`,
        id,
        revision,
        machine,
        node,
        p.id,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      ...this.guard(),
    ]);
    return this.publicStatus(p, machine, node, id, true);
  }
  async resumeCleanup(
    p: Principal,
    machine: string,
    node: string,
    id: string,
    revision: number,
    b: CertificateWorkflowBinding,
  ) {
    await this.read(p, machine, node, id, true);
    await this.write(p, "node.certificate_cleanup_resumed", id, [
      this.statement(
        `UPDATE certificate_workflows AS w SET attempts=0,last_error=NULL,next_run_at=unixepoch(),revision=revision+1,updated_at=unixepoch() WHERE w.request_id=? AND w.revision=? AND w.state='cancel_requested' AND w.last_error IS NOT NULL AND w.cleanup_until>unixepoch() AND w.lease_token IS NULL AND w.issuer_origin=? AND w.issuer_id=? AND w.account_url=? AND w.account_key_sha256=? AND ${workflowCleanupTask} AND EXISTS(SELECT 1 ${certificateTaskJoins} WHERE c.id=w.request_id AND c.machine_id=? AND c.node_id=? AND c.owner_id=? ${machineDNSAccess(p, true)})`,
        id,
        revision,
        b.issuer_origin,
        b.issuer_id,
        b.account_url,
        b.account_key_sha256,
        machine,
        node,
        p.id,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      ...this.guard(),
    ]);
    return this.publicStatus(p, machine, node, id, true);
  }
  async dueCleanup(limit = 5) {
    return (
      await this.statement(
        "SELECT request_id FROM certificate_workflows WHERE state='cancel_requested' AND next_run_at<=unixepoch() AND (lease_until IS NULL OR lease_until<=unixepoch()) AND last_error IS NULL ORDER BY next_run_at LIMIT ?",
        limit,
      ).all<{ request_id: string }>()
    ).results.map((r) => r.request_id);
  }
  async claimCleanup(
    id: string,
    b: CertificateWorkflowBinding,
  ): Promise<CertificateWorkflowAuthority | null> {
    const token = crypto.randomUUID();
    const row = await this.statement(
      `UPDATE certificate_workflows AS w SET lease_token=?,lease_until=unixepoch()+60,revision=revision+1,attempts=attempts+1,updated_at=unixepoch() WHERE w.request_id=? AND w.state='cancel_requested' AND w.stage='cleanup' AND w.cleanup_until>unixepoch() AND w.next_run_at<=unixepoch() AND w.attempts<12 AND (w.lease_until IS NULL OR w.lease_until<=unixepoch()) AND w.issuer_origin=? AND w.issuer_id=? AND w.account_url=? AND w.account_key_sha256=? AND ${workflowCleanupTask}
   RETURNING request_id,stage,revision,(SELECT owner_id FROM certificate_tasks WHERE id=request_id) AS owner_id`,
      token,
      id,
      b.issuer_origin,
      b.issuer_id,
      b.account_url,
      b.account_key_sha256,
    ).first<{
      request_id: string;
      stage: string;
      revision: number;
      owner_id: string;
    }>();
    if (!row) {
      await this.statement(
        `UPDATE certificate_workflows AS w SET last_error=CASE WHEN attempts>=12 THEN 'stage_budget_exhausted' WHEN cleanup_until<=unixepoch() OR NOT ${workflowCleanupTask} THEN 'authorization_changed' ELSE 'execution_unavailable' END,revision=revision+1,lease_token=NULL,lease_until=NULL,updated_at=unixepoch() WHERE request_id=? AND state='cancel_requested' AND last_error IS NULL AND (lease_until IS NULL OR lease_until<=unixepoch()) AND (attempts>=12 OR cleanup_until<=unixepoch() OR NOT ${workflowCleanupTask} OR issuer_origin<>? OR issuer_id<>? OR account_url<>? OR account_key_sha256<>?)`,
        id,
        b.issuer_origin,
        b.issuer_id,
        b.account_url,
        b.account_key_sha256,
      ).run();
      return null;
    }
    return {
      kind: "certificate_workflow",
      cleanup_only: true,
      ...row,
      lease_token: token,
    };
  }
  async facts(a: CertificateWorkflowAuthority) {
    const rows = await this.db.batch([
      ...this.workflowGuard(a, a.request_id),
      this.statement(
        `SELECT c.machine_id,c.node_id,
  (SELECT state FROM certificate_orders WHERE request_id=c.id) AS order_state,
  (SELECT state FROM certificate_txt_operations WHERE request_id=c.id) AS txt_state,
  (SELECT state FROM certificate_challenge_operations WHERE request_id=c.id) AS challenge_state,
  (SELECT state FROM certificate_issuance_operations WHERE request_id=c.id) AS issuance_state
  FROM certificate_tasks c WHERE c.id=?`,
        a.request_id,
      ),
    ]);
    return rows.at(-1)!.results[0] as {
      machine_id: string;
      node_id: string;
      order_state: string | null;
      txt_state: string | null;
      challenge_state: string | null;
      issuance_state: string | null;
    };
  }
  async finish(a: CertificateWorkflowAuthority) {
    if (!a.cleanup_only)
      throw new AppError("forbidden", 403, "取消完成需要独立清理授权。");
    await this.db.batch([
      ...this.workflowGuard(a, a.request_id),
      this.statement(
        `UPDATE certificate_tasks SET state='cancelled',revision=revision+1,updated_at=unixepoch() WHERE id IN(SELECT w.request_id FROM certificate_workflows w WHERE w.request_id=? AND ${settled})`,
        a.request_id,
      ),
      ...this.guard(),
      this.statement(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,task_id) VALUES(?,?,'node.certificate_cancelled',?,?,?)",
        crypto.randomUUID(),
        a.owner_id,
        a.request_id,
        new Date().toISOString(),
        a.request_id,
      ),
    ]);
  }
  async stop(a: CertificateWorkflowAuthority) {
    await this.statement(
      "UPDATE certificate_workflows SET last_error='execution_unavailable',revision=revision+1,lease_token=NULL,lease_until=NULL,updated_at=unixepoch() WHERE request_id=? AND revision=? AND lease_token=? AND state='cancel_requested'",
      a.request_id,
      a.revision,
      a.lease_token,
    ).run();
  }
}
