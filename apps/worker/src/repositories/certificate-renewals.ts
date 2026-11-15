import { CertificateTasksRepository } from "./certificate-tasks.ts";
import {
  certificateTaskJoins,
  certificateResourceAuthority,
} from "./certificate-task-access.ts";
import { machineDNSAccess } from "./machine-dns-access.ts";
import type { Principal } from "../services/principal.ts";
import type { CertificateWorkflowBinding } from "../domain/certificate-workflow.ts";
import { AppError } from "../services/errors.ts";
import { certificateRenewalAt } from "../domain/certificate-renewal.ts";
import { certificateRenewalResponseSchema } from "@palsproxy/contracts";
const resource = certificateResourceAuthority.replaceAll(
  "c.creator_key_hash",
  "rp.creator_key_hash",
);
const eligible = `${resource} AND m.enrollment_state='paired' AND n.archived_at IS NULL AND n.paused=0
 AND (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=(SELECT COALESCE(s.member_revision,d.node_revision) FROM node_certificate_selections s JOIN certificate_deployments d ON d.request_id=s.request_id WHERE s.node_id=n.id)
 AND EXISTS(SELECT 1 FROM node_certificate_selections selected WHERE selected.node_id=c.node_id AND (selected.request_id=c.id OR selected.request_id=rp.active_request_id))`;
const joins = `FROM certificate_renewal_policies rp JOIN certificate_tasks c ON c.id=rp.base_request_id JOIN machines m ON m.id=c.machine_id JOIN node_instances n ON n.id=c.node_id JOIN dns_connections d ON d.id=c.connection_id JOIN members owner ON owner.id=c.owner_id JOIN certificate_workflows w ON w.request_id=c.id`;
export class CertificateRenewalsRepository extends CertificateTasksRepository {
  async readPolicy(p: Principal, machine: string, node: string, write = false) {
    const rows = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT rp.node_id,rp.state,rp.revision,rp.base_request_id,rp.next_run_at,rp.active_request_id,rp.last_error,rp.updated_at ${joins} WHERE c.machine_id=? AND c.node_id=? AND rp.owner_id=? AND m.owner_id=rp.owner_id AND d.owner_id=rp.owner_id ${machineDNSAccess(p, write)}`,
        machine,
        node,
        p.id,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    return certificateRenewalResponseSchema.parse({
      policy: rows.at(-1)!.results[0] ?? null,
    });
  }
  async configure(
    p: Principal,
    machine: string,
    node: string,
    input: { enabled: boolean; request_id: string; revision: number },
    binding: CertificateWorkflowBinding,
  ) {
    await this.read(p, machine, node, input.request_id, true);
    if (!input.enabled) {
      await this.write(p, "node.certificate_renewal_disabled", node, [
        this.statement(
          `UPDATE certificate_renewal_policies SET state='disabled',revision=revision+1,last_error=NULL,updated_at=unixepoch() WHERE node_id=? AND owner_id=? AND revision=? AND EXISTS(SELECT 1 ${certificateTaskJoins} WHERE c.id=certificate_renewal_policies.base_request_id AND c.machine_id=? AND c.node_id=? AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id ${machineDNSAccess(p, true)})`,
          node,
          p.id,
          input.revision,
          machine,
          node,
          ...(p.kind === "key" ? [p.hash] : []),
        ),
        ...this.guard(),
      ]);
      return;
    }
    const cert = await this.statement(
      "SELECT json_extract(receipt_json,'$.certificate.not_before') AS start,json_extract(receipt_json,'$.certificate.not_after') AS end FROM certificate_issuance_operations WHERE request_id=? AND state='issued'",
      input.request_id,
    ).first<{ start: string; end: string }>();
    if (!cert)
      throw new AppError("revision_conflict", 409, "请先完成一次证书部署。");
    const next = certificateRenewalAt(cert.start, cert.end);
    await this.write(p, "node.certificate_renewal_enabled", node, [
      this.statement(
        `INSERT INTO certificate_renewal_policies(node_id,owner_id,base_request_id,creator_key_hash,submitter_kind,state,revision,next_run_at,created_at,updated_at)
   SELECT c.node_id,c.owner_id,c.id,?,?,'active',1,?,unixepoch(),unixepoch() ${certificateTaskJoins} JOIN certificate_workflows w ON w.request_id=c.id
   WHERE c.id=? AND c.machine_id=? AND c.node_id=? AND c.owner_id=? AND c.completed_at IS NOT NULL AND w.state='completed' AND w.deploy=1
   AND w.issuer_origin=? AND w.issuer_id=? AND w.account_url=? AND w.account_key_sha256=?
   AND owner.status='active' AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id AND m.enrollment_state='paired' AND n.archived_at IS NULL AND n.paused=0
   AND (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=(SELECT COALESCE(s.member_revision,d.node_revision) FROM node_certificate_selections s JOIN certificate_deployments d ON d.request_id=s.request_id WHERE s.node_id=n.id)
   AND d.status='active' AND d.revision=c.connection_revision AND EXISTS(SELECT 1 FROM json_each(d.names) WHERE value=c.server_name)
   AND EXISTS(SELECT 1 FROM node_certificate_selections WHERE node_id=c.node_id AND request_id=c.id)
   AND NOT EXISTS(SELECT 1 FROM certificate_tasks pending WHERE pending.node_id=c.node_id AND pending.state<>'cancelled' AND pending.completed_at IS NULL)
   AND ((?=0 AND NOT EXISTS(SELECT 1 FROM certificate_renewal_policies WHERE node_id=c.node_id)) OR EXISTS(SELECT 1 FROM certificate_renewal_policies WHERE node_id=c.node_id AND revision=?)) ${machineDNSAccess(p, true)}
   ON CONFLICT(node_id) DO UPDATE SET base_request_id=excluded.base_request_id,creator_key_hash=excluded.creator_key_hash,submitter_kind=excluded.submitter_kind,state='active',revision=certificate_renewal_policies.revision+1,next_run_at=excluded.next_run_at,active_request_id=NULL,last_error=NULL,updated_at=unixepoch()`,
        p.kind === "key" ? p.hash : null,
        p.kind,
        next,
        input.request_id,
        machine,
        node,
        p.id,
        binding.issuer_origin,
        binding.issuer_id,
        binding.account_url,
        binding.account_key_sha256,
        input.revision,
        input.revision,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      ...this.guard(),
    ]);
  }
  async due(limit = 5) {
    return (
      await this.statement(
        "SELECT node_id,revision FROM certificate_renewal_policies WHERE state='active' AND next_run_at<=unixepoch() ORDER BY next_run_at,node_id LIMIT ?",
        limit,
      ).all<{ node_id: string; revision: number }>()
    ).results;
  }
  async dispatch(
    node: string,
    revision: number,
    b: CertificateWorkflowBinding,
  ) {
    const policy = await this.statement(
      `SELECT rp.*,c.machine_id,w.issuer_origin,w.issuer_id,w.account_url,w.account_key_sha256 ${joins} WHERE rp.node_id=? AND rp.revision=? AND rp.state='active'`,
      node,
      revision,
    ).first();
    if (!policy) return;
    const valid = await this.statement(
      `SELECT rp.node_id ${joins} WHERE rp.node_id=? AND rp.revision=? AND ${eligible} AND w.issuer_origin=? AND w.issuer_id=? AND w.account_url=? AND w.account_key_sha256=?`,
      node,
      revision,
      b.issuer_origin,
      b.issuer_id,
      b.account_url,
      b.account_key_sha256,
    ).first();
    if (!valid) {
      await this.block(node, revision, "authorization_changed");
      return;
    }
    if (policy.active_request_id) {
      await this.reconcile(node, revision, String(policy.active_request_id));
      return;
    }
    const id = crypto.randomUUID();
    // The policy revision and resource checks are the authority; never fabricate a user session.
    await this.db.batch([
      this.statement(
        `INSERT INTO certificate_tasks(id,owner_id,machine_id,node_id,node_revision,connection_id,connection_revision,server_name,environment,creator_key_hash,state,revision,created_at,expires_at,updated_at,renewal_node_id,renewal_revision)
    SELECT ?,c.owner_id,c.machine_id,c.node_id,(SELECT MAX(revision) FROM node_config_versions WHERE node_id=c.node_id AND sealed=1),c.connection_id,c.connection_revision,c.server_name,c.environment,rp.creator_key_hash,'awaiting_csr',1,unixepoch(),unixepoch()+3600,unixepoch(),rp.node_id,rp.revision ${joins}
    WHERE rp.node_id=? AND rp.revision=? AND rp.state='active' AND rp.active_request_id IS NULL AND rp.next_run_at<=unixepoch() AND ${eligible}
    AND w.issuer_origin=? AND w.issuer_id=? AND w.account_url=? AND w.account_key_sha256=?
    AND NOT EXISTS(SELECT 1 FROM certificate_tasks pending WHERE pending.node_id=c.node_id AND pending.state<>'cancelled' AND pending.completed_at IS NULL)`,
        id,
        node,
        revision,
        b.issuer_origin,
        b.issuer_id,
        b.account_url,
        b.account_key_sha256,
      ),
      ...this.guard(),
      this.statement(
        `INSERT INTO certificate_workflows(request_id,submitter_kind,issuer_origin,issuer_id,account_url,account_key_sha256,deploy,deadline,next_run_at,created_at,updated_at)
    SELECT ?,rp.submitter_kind,w.issuer_origin,w.issuer_id,w.account_url,w.account_key_sha256,1,unixepoch()+3600,unixepoch(),unixepoch(),unixepoch() ${joins} WHERE rp.node_id=? AND rp.revision=?`,
        id,
        node,
        revision,
      ),
      ...this.guard(),
      this.statement(
        "UPDATE certificate_renewal_policies SET active_request_id=?,next_run_at=unixepoch()+60,updated_at=unixepoch() WHERE node_id=? AND revision=? AND active_request_id IS NULL",
        id,
        node,
        revision,
      ),
      ...this.guard(),
      this.statement(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,task_id) VALUES(?,?,'node.certificate_renewal_started',?,?,?)",
        crypto.randomUUID(),
        String(policy.owner_id),
        id,
        new Date().toISOString(),
        id,
      ),
    ]);
  }
  private async block(node: string, revision: number, reason: string) {
    await this.statement(
      "UPDATE certificate_renewal_policies SET state='attention',last_error=?,revision=revision+1,updated_at=unixepoch() WHERE node_id=? AND revision=? AND state='active'",
      reason,
      node,
      revision,
    ).run();
  }
  private async reconcile(node: string, revision: number, id: string) {
    const result = await this.statement(
      "SELECT w.state,c.completed_at,json_extract(i.receipt_json,'$.certificate.not_before') AS start,json_extract(i.receipt_json,'$.certificate.not_after') AS end FROM certificate_workflows w JOIN certificate_tasks c ON c.id=w.request_id LEFT JOIN certificate_issuance_operations i ON i.request_id=c.id WHERE w.request_id=?",
      id,
    ).first<{
      state: string;
      completed_at: number | null;
      start: string;
      end: string;
    }>();
    if (result?.state === "completed" && result.completed_at) {
      await this.statement(
        "UPDATE certificate_renewal_policies SET base_request_id=?,active_request_id=NULL,next_run_at=?,last_error=NULL,updated_at=unixepoch() WHERE node_id=? AND revision=? AND state='active' AND active_request_id=?",
        id,
        certificateRenewalAt(result.start, result.end),
        node,
        revision,
        id,
      ).run();
    } else if (result?.state === "attention")
      await this.statement(
        "UPDATE certificate_renewal_policies SET last_error='renewal_failed',next_run_at=unixepoch()+300,updated_at=unixepoch() WHERE node_id=? AND revision=? AND state='active'",
        node,
        revision,
      ).run();
    else if (
      result &&
      ["failed", "cancelled", "cancel_requested"].includes(result.state)
    )
      await this.block(node, revision, "renewal_failed");
    else
      await this.statement(
        "UPDATE certificate_renewal_policies SET next_run_at=unixepoch()+60,last_error=NULL WHERE node_id=? AND revision=? AND state='active'",
        node,
        revision,
      ).run();
  }
}
