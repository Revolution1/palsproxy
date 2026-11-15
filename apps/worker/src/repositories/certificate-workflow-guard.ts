import type { CertificateWorkflowAuthority } from "../domain/certificate-workflow.ts";
import type { CircleRepository } from "./circle.ts";
import { AppError } from "../services/errors.ts";
import {
  certificateTaskJoins,
  certificateTaskLive,
  certificateResourceAuthority,
} from "./certificate-task-access.ts";
export const workflowCurrentTask = `EXISTS(SELECT 1 ${certificateTaskJoins} WHERE c.id=w.request_id AND c.state<>'cancelled' AND ${certificateTaskLive})`;
// Cleanup retains exact DNS/version and current original Key grants, but can outlive
// node changes and the issuance deadline. It never authorizes issuance writes.
export const workflowCleanupTask = `EXISTS(SELECT 1 ${certificateTaskJoins} WHERE c.id=w.request_id AND c.state<>'cancelled' AND c.completed_at IS NULL AND ${certificateResourceAuthority})`;
export function workflowGuard(
  repo: Pick<CircleRepository, "statement">,
  authority: CertificateWorkflowAuthority,
  requestId: string,
) {
  if (
    authority.kind !== "certificate_workflow" ||
    authority.request_id !== requestId
  )
    throw new AppError("forbidden", 403, "证书任务授权不匹配。");
  const guard = crypto.randomUUID();
  return [
    repo.statement(
      `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(
   SELECT 1 FROM certificate_workflows w JOIN certificate_tasks c ON c.id=w.request_id WHERE w.request_id=? AND c.owner_id=? AND w.stage=? AND w.revision=? AND w.lease_token=? AND w.lease_until>unixepoch() AND ${authority.cleanup_only ? `w.cleanup_until>unixepoch() AND w.state='cancel_requested' AND w.stage='cleanup' AND ${workflowCleanupTask}` : `w.deadline>unixepoch() AND w.state='active' AND ${workflowCurrentTask}`}
  ) THEN 1 ELSE 0 END`,
      guard,
      requestId,
      authority.owner_id,
      authority.stage,
      authority.revision,
      authority.lease_token,
    ),
    repo.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
  ];
}
