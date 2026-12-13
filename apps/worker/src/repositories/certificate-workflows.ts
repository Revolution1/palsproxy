import { certificateWorkflowSchema } from "@palsproxy/contracts";
import { CertificateDeploymentsRepository } from "./certificate-deployments.ts";
import { certificateStageFacts } from "../domain/certificate-workflow-stages.ts";
import {
  workflowGuard,
  workflowCurrentTask as currentTask,
} from "./certificate-workflow-guard.ts";
import { certificateEnvironmentForURL, certificateIssuerBindingSchema } from "@palsproxy/contracts";
import type {
  CertificateWorkflowAuthority,
  CertificateWorkflowBinding,
} from "../domain/certificate-workflow.ts";
import type { Principal } from "../services/principal.ts";
import {
  CertificateTasksRepository,
  type TaskPins,
} from "./certificate-tasks.ts";
import {
  certificateTaskJoins,
  certificateTaskLive,
} from "./certificate-task-access.ts";
import { AppError } from "../services/errors.ts";
const issuerMatches = `w.issuer_origin=? AND w.issuer_id=? AND w.account_url=? AND w.account_key_sha256=?`;
function issuerArgs(binding: CertificateWorkflowBinding) {
  const b = certificateIssuerBindingSchema.parse(binding);
  return [b.issuer_origin, b.issuer_id, b.account_url, b.account_key_sha256];
}
export class CertificateWorkflowsRepository extends CertificateTasksRepository {
  async start(
    p: Principal,
    input: TaskPins,
    binding: CertificateWorkflowBinding,
    deploy: boolean,
    renewAfterInstall = false,
  ) {
    if ((input.environment ?? "staging") !== certificateEnvironmentForURL(binding.account_url)) throw new AppError("invalid_input",400,"证书环境与签发账户不一致。");
    const pins = issuerArgs(binding),
      now = Math.floor(Date.now() / 1000);
    await this.write(p, "node.certificate_requested", input.node_id, [
      ...this.createStatements(p, input, now),
      this.statement(
        `INSERT INTO certificate_workflows(request_id,submitter_kind,issuer_origin,issuer_id,account_url,account_key_sha256,deploy,renewal_policy_revision,deadline,next_run_at,created_at,updated_at)
    SELECT c.id,?,?,?,?,?,?,CASE WHEN ? THEN COALESCE((SELECT revision FROM certificate_renewal_policies WHERE node_id=c.node_id),0) END,c.expires_at,?,?,? FROM certificate_tasks c WHERE c.id=? AND c.owner_id=?
    ON CONFLICT(request_id) DO UPDATE SET request_id=excluded.request_id WHERE certificate_workflows.submitter_kind=excluded.submitter_kind AND certificate_workflows.issuer_origin=excluded.issuer_origin AND certificate_workflows.issuer_id=excluded.issuer_id AND certificate_workflows.account_url=excluded.account_url AND certificate_workflows.account_key_sha256=excluded.account_key_sha256 AND certificate_workflows.deploy=excluded.deploy AND (certificate_workflows.renewal_policy_revision IS NULL)=(excluded.renewal_policy_revision IS NULL) AND certificate_workflows.state='active'`,
        p.kind,
        ...pins,
        Number(deploy),
        Number(deploy && renewAfterInstall),
        now,
        now,
        now,
        input.request_id,
        p.id,
      ),
      ...this.guard(),
    ]);
    return this.read(
      p,
      input.machine_id,
      input.node_id,
      input.request_id,
      true,
    );
  }

  async publicStatus(
    p: Principal,
    machine: string,
    node: string,
    id: string,
    write = false,
  ) {
    await this.read(p, machine, node, id, write);
    const scopeGuard = crypto.randomUUID();
    const rows = await this.db.batch<Record<string, unknown>>([
      ...this.principalGuard(p),
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM certificate_tasks c JOIN machine_runtime m ON m.id=c.machine_id JOIN dns_connections d ON d.id=c.connection_id WHERE c.id=? AND c.machine_id=? AND c.node_id=? AND c.owner_id=? AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id) THEN 1 ELSE 0 END`,
        scopeGuard,
        id,
        machine,
        node,
        p.id,
      ),
      this.statement(
        "DELETE FROM auth_transaction_guards WHERE id=?",
        scopeGuard,
      ),
      this.statement(
        `SELECT w.request_id,w.state,w.stage,w.revision,w.deploy,w.deadline,w.next_run_at,w.attempts,w.last_error,w.created_at,w.updated_at FROM certificate_workflows w JOIN certificate_tasks c ON c.id=w.request_id JOIN machine_runtime m ON m.id=c.machine_id JOIN dns_connections d ON d.id=c.connection_id WHERE c.id=? AND c.machine_id=? AND c.node_id=? AND c.owner_id=? AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id`,
        id,
        machine,
        node,
        p.id,
      ),
    ]);
    const row = rows.at(-1)!.results[0];
    return {
      workflow: row
        ? certificateWorkflowSchema.parse({ ...row, deploy: !!row.deploy })
        : null,
    };
  }
  async resume(
    p: Principal,
    machine: string,
    node: string,
    id: string,
    revision: number,
    binding: CertificateWorkflowBinding,
  ) {
    await this.read(p, machine, node, id, true);
    await this.write(p, "node.certificate_workflow_resumed", id, [
      this.statement(
        `UPDATE certificate_workflows AS w SET state='active',attempts=0,last_error=NULL,next_run_at=unixepoch(),lease_token=NULL,lease_until=NULL,revision=revision+1,updated_at=unixepoch()
    WHERE w.request_id=? AND w.revision=? AND w.state='attention' AND w.deadline>unixepoch() AND ${issuerMatches} AND EXISTS(SELECT 1 ${certificateTaskJoins} WHERE c.id=w.request_id AND c.machine_id=? AND c.node_id=? AND c.owner_id=? AND c.state<>'cancelled' AND ${certificateTaskLive})`,
        id,
        revision,
        ...issuerArgs(binding),
        machine,
        node,
        p.id,
      ),
      ...this.guard(),
    ]);
    return this.publicStatus(p, machine, node, id, true);
  }
  async due(limit = 5) {
    const rows = await this.statement(
      `SELECT w.request_id FROM certificate_workflows w WHERE w.state='active' AND w.next_run_at<=unixepoch() AND (w.lease_until IS NULL OR w.lease_until<=unixepoch()) ORDER BY w.next_run_at,w.request_id LIMIT ?`,
      limit,
    ).all<{ request_id: string }>();
    return rows.results.map((row) => row.request_id);
  }
  async inspect(a: CertificateWorkflowAuthority) {
    const rows = await this.db.batch([
      ...this.workflowGuard(a, a.request_id),
      this.statement(
        `SELECT c.machine_id,c.node_id,c.state AS task_state,(SELECT deploy FROM certificate_workflows WHERE request_id=c.id) AS deploy,(SELECT revision FROM machine_runtime WHERE id=c.machine_id) AS machine_revision,(SELECT state FROM certificate_txt_operations WHERE request_id=c.id) AS txt_state,(SELECT state FROM certificate_challenge_operations WHERE request_id=c.id) AS challenge_state FROM certificate_tasks c WHERE c.id=?`,
        a.request_id,
      ),
    ]);
    return rows.at(-1)!.results[0] as {
      machine_id: string;
      node_id: string;
      task_state: string;
      deploy: number;
      machine_revision: number;
      txt_state: string | null;
      challenge_state: string | null;
    };
  }

  async complete(a: CertificateWorkflowAuthority) {
    if(a.cleanup_only)throw new AppError('forbidden',403,'清理授权不能完成部署。');
    const context = await this.inspect(a);
    const e = await new CertificateDeploymentsRepository(
      this.db,
    ).completionEvidence(a, context.machine_id, context.node_id, a.request_id);
    if (e.projection.received_at === null) return false;
    const loaded = e.projection.loading;
    if (
      context.deploy &&
      (a.stage !== "loading" ||
        loaded.state !== "loaded" ||
        !loaded.valid_until)
    )
      return false;
    if (!context.deploy && a.stage !== "delivery") return false;
    const until = context.deploy
      ? Math.floor(Date.parse(loaded.valid_until!) / 1000)
      : 0;
    await this.db.batch([
      ...this.workflowGuard(a, a.request_id),
      this.statement(
        `UPDATE certificate_workflows AS w SET state='completed',last_error=NULL,revision=revision+1,lease_token=NULL,lease_until=NULL,updated_at=unixepoch() WHERE request_id=?
    AND EXISTS(SELECT 1 FROM certificate_receipts WHERE request_id=w.request_id)
    AND EXISTS(SELECT 1 FROM certificate_issuance_operations WHERE request_id=w.request_id AND state='issued')
    AND NOT EXISTS(SELECT 1 FROM certificate_txt_operations WHERE request_id=w.request_id AND state NOT IN ('cleaned','not_required'))
    AND (w.deploy=0 OR (? > unixepoch() AND EXISTS(SELECT 1 FROM certificate_tasks c JOIN machine_runtime m ON m.id=c.machine_id JOIN machine_presence_runtime p ON p.machine_id=m.id JOIN node_certificate_selections s ON s.node_id=c.node_id WHERE c.id=w.request_id AND s.request_id=c.id AND m.desired_revision=? AND m.heartbeat IS ? AND m.last_received_at IS ? AND p.payload IS ?)))`,
        a.request_id,
        until,
        e.desired_revision,
        e.heartbeat,
        e.last_received_at,
        e.presence,
      ),
      ...this.guard(),
      this.statement(
        "UPDATE certificate_tasks SET completed_at=unixepoch(),updated_at=unixepoch() WHERE id=? AND completed_at IS NULL",
        a.request_id,
      ),
      ...this.guard(),
      this.statement(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,task_id) VALUES(?,?,'node.certificate_completed',?,?,?)",
        crypto.randomUUID(),
        a.owner_id,
        a.request_id,
        new Date().toISOString(),
        a.request_id,
      ),
    ]);
    return true;
  }
  async advance(a: CertificateWorkflowAuthority, next: string) {
    if(a.cleanup_only)throw new AppError('forbidden',403,'清理授权不能推进签发。');
    const key = a.stage + ":" + next;
    if (!Object.hasOwn(certificateStageFacts, key))
      throw new AppError("invalid_input", 400, "证书阶段变化无效。");
    const fact =
      certificateStageFacts[key as keyof typeof certificateStageFacts];
    await this.db.batch([
      ...this.workflowGuard(a, a.request_id),
      this.statement(
        `UPDATE certificate_workflows AS w SET stage=?,revision=revision+1,attempts=0,last_error=NULL,lease_token=NULL,lease_until=NULL,next_run_at=unixepoch(),updated_at=unixepoch() WHERE w.request_id=? AND (${fact})`,
        next,
        a.request_id,
      ),
      ...this.guard(),
    ]);
  }
  // Record a blocked outcome under the original lease without granting any resource action.
  async attention(a: CertificateWorkflowAuthority, code: string) {
    const safe = [
      "authorization_changed",
      "stage_budget_exhausted",
      "authorization_failed",
      "execution_unavailable",
    ];
    if (!safe.includes(code))
      throw new AppError("invalid_input", 400, "工作流错误类型无效。");
    await this.statement(
      `UPDATE certificate_workflows SET state='attention',last_error=?,revision=revision+1,lease_token=NULL,lease_until=NULL,updated_at=unixepoch() WHERE request_id=? AND revision=? AND stage=? AND lease_token=? AND lease_until>unixepoch() AND state='active'`,
      code,
      a.request_id,
      a.revision,
      a.stage,
      a.lease_token,
    ).run();
  }
  async blockUnclaimable(id: string, binding: CertificateWorkflowBinding) {
    await this.statement(
      `UPDATE certificate_workflows AS w SET state='attention',last_error=CASE WHEN attempts>=12 THEN 'stage_budget_exhausted' WHEN w.deadline<=unixepoch() OR NOT ${currentTask} THEN 'authorization_changed' ELSE 'execution_unavailable' END,revision=revision+1,lease_token=NULL,lease_until=NULL,updated_at=unixepoch() WHERE w.request_id=? AND w.state='active' AND (w.lease_until IS NULL OR w.lease_until<=unixepoch()) AND (w.attempts>=12 OR w.deadline<=unixepoch() OR NOT ${currentTask} OR NOT (${issuerMatches}))`,
      id,
      ...issuerArgs(binding),
    ).run();
  }
  /** A single atomic claim; no credential material or fabricated Principal. */
  async claim(
    id: string,
    binding: CertificateWorkflowBinding,
  ): Promise<CertificateWorkflowAuthority | null> {
    const token = crypto.randomUUID();
    const row = await this.statement(
      `UPDATE certificate_workflows AS w SET lease_token=?,lease_until=unixepoch()+60,revision=revision+1,attempts=attempts+1,updated_at=unixepoch()
   WHERE w.request_id=? AND w.state='active' AND w.next_run_at<=unixepoch() AND w.deadline>unixepoch()
    AND (w.lease_until IS NULL OR w.lease_until<=unixepoch()) AND w.attempts<12 AND ${issuerMatches} AND ${currentTask}
   RETURNING request_id,stage,revision,(SELECT owner_id FROM certificate_tasks WHERE id=request_id) AS owner_id`,
      token,
      id,
      ...issuerArgs(binding),
    ).first<{
      request_id: string;
      stage: string;
      revision: number;
      owner_id: string;
    }>();
    return row
      ? { kind: "certificate_workflow", ...row, lease_token: token }
      : null;
  }
  /** Call inside the same transaction as each stage mutation, with its exact task ID. */
  workflowGuard(authority: CertificateWorkflowAuthority, requestId: string) {
    return workflowGuard(this, authority, requestId);
  }

  /** Waiting for an observation does not advance a stage or reset its attempt budget. */
  async release(authority: CertificateWorkflowAuthority, delaySeconds: number) {
    if (
      !Number.isInteger(delaySeconds) ||
      delaySeconds < 1 ||
      delaySeconds > 300
    )
      throw new AppError("invalid_input", 400, "调度间隔无效。");
    await this.db.batch([
      ...this.workflowGuard(authority, authority.request_id),
      this.statement(
        `UPDATE certificate_workflows SET lease_token=NULL,lease_until=NULL,next_run_at=unixepoch()+?,updated_at=unixepoch(),revision=revision+1 WHERE request_id=?`,
        delaySeconds,
        authority.request_id,
      ),
    ]);
  }
}
