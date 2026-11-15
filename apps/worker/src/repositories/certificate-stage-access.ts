import type { DatabaseStatement } from "../database/port.ts";

import type {
  CertificateWorkflowBinding,
  CertificateActor,
} from "../domain/certificate-workflow.ts";
import type { ReadPrincipal } from "../services/principal.ts";
import { CircleRepository } from "./circle.ts";
import { workflowGuard } from "./certificate-workflow-guard.ts";
import { machineDNSAccess } from "./machine-dns-access.ts";
import { AppError } from "../services/errors.ts";
/** Certificate SQL already binds its task ID; this adds the exact background task boundary. */
export function certificateAccess(p: CertificateActor, write: boolean) {
  if (p.kind !== "certificate_workflow") return machineDNSAccess(p, write);
  // A canonical UUID is the only literal accepted here; never interpolate credentials or input text.
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      p.request_id,
    )
  )
    throw new AppError("forbidden", 403, "证书任务授权无效。");
  return `AND c.id='${p.request_id}'`;
}
export function certificateGuard(repo: CircleRepository, p: CertificateActor) {
  return p.kind === "certificate_workflow"
    ? workflowGuard(repo, p, p.request_id)
    : repo.principalGuard(p);
}
/** Only certificate stage repositories opt into background writes. General write remains unchanged. */
export class CertificateStageRepository extends CircleRepository {
  issuerGuard(p: CertificateActor, b: CertificateWorkflowBinding) {
    if (p.kind !== "certificate_workflow") return [];
    const id = crypto.randomUUID();
    return [
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM certificate_workflows WHERE request_id=? AND issuer_origin=? AND issuer_id=? AND account_url=? AND account_key_sha256=?) THEN 1 ELSE 0 END",
        id,
        p.request_id,
        b.issuer_origin,
        b.issuer_id,
        b.account_url,
        b.account_key_sha256,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", id),
    ];
  }
  override principalGuard(
    p:
      | ReadPrincipal
      | Extract<CertificateActor, { kind: "certificate_workflow" }>,
  ) {
    return p.kind === "certificate_workflow"
      ? workflowGuard(this, p, p.request_id)
      : super.principalGuard(p);
  }
  override async write(
    p: CertificateActor,
    action: string,
    id: string,
    statements: DatabaseStatement[],
  ) {
    if (p.kind !== "certificate_workflow")
      return super.write(p, action, id, statements);
    if (p.cleanup_only && action !== 'node.certificate_txt_cleanup_submitted')
      throw new AppError('forbidden',403,'清理授权不能继续签发或部署。');
    if (!action.startsWith("node.certificate_") || id !== p.request_id)
      throw new AppError("forbidden", 403, "证书阶段操作不匹配。");
    try {
      await this.db.batch([
        ...workflowGuard(this, p, id),
        ...statements,
        this.statement(
          "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,task_id) VALUES(?,?,?,?,?,?)",
          crypto.randomUUID(),
          p.owner_id,
          action,
          id,
          new Date().toISOString(),
          p.request_id,
        ),
      ]);
    } catch (error) {
      if (
        String(error).includes("CHECK constraint failed") ||
        String(error).includes("UNIQUE constraint failed")
      )
        throw new AppError("revision_conflict", 409, "证书任务或授权已变化。");
      throw error;
    }
  }
}
