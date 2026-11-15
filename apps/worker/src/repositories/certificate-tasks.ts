import {
  certificateGuard,
  certificateAccess,
} from "./certificate-stage-access.ts";
import {
  certificateOwner,
  type CertificateActor,
} from "../domain/certificate-workflow.ts";
import { agentCertificateTasksSchema } from "@palsproxy/contracts";
import {
  certificateTaskSchema,
  type CertificateRequestIntent,
} from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import { machineDNSAccess } from "./machine-dns-access.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
export type TaskPins = CertificateRequestIntent & {
  environment?: "staging" | "production";
  connection_id: string;
  connection_revision: number;
};
import {
  certificateTaskJoins as joins,
  certificateTaskLive as live,
} from "./certificate-task-access.ts";
const fields = `c.id AS request_id,c.machine_id,c.node_id,c.node_revision,c.connection_id,c.connection_revision,c.server_name,c.environment,c.state,c.revision,c.csr_sha256,c.created_at,c.expires_at,c.updated_at,CASE WHEN ${live} AND c.state<>'cancelled' THEN 1 ELSE 0 END AS authorization_current`;
export class CertificateTasksRepository extends CircleRepository {
  private safe(row: any) {
    return certificateTaskSchema.parse({
      ...row,
      authorization_current: !!row.authorization_current,
    });
  }
  async read(
    p: CertificateActor,
    machine: string,
    node: string,
    id: string,
    write = false,
  ) {
    const rows = await this.db.batch([
      ...certificateGuard(this, p),
      this.statement(
        `SELECT ${fields} ${joins} WHERE c.id=? AND c.machine_id=? AND c.node_id=? AND c.owner_id=? AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id ${certificateAccess(p, write)}`,
        id,
        machine,
        node,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    const row = rows.at(-1)!.results[0];
    if (!row)
      throw new AppError("not_found", 404, "证书任务不存在或不可访问。");
    return this.safe(row);
  }
  async latest(p: Principal, machine: string, node: string) {
    const rows = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT ${fields} ${joins} WHERE c.machine_id=? AND c.node_id=? AND c.owner_id=? AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id ${machineDNSAccess(p, false)} ORDER BY (c.state<>'cancelled') DESC,c.created_at DESC,c.id DESC LIMIT 1`,
        machine,
        node,
        p.id,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    const row = rows.at(-1)!.results[0];
    return { task: row ? this.safe(row) : null };
  }
  async create(p: Principal, input: TaskPins) {
    const now = Math.floor(Date.now() / 1000);
    await this.write(
      p,
      "node.certificate_requested",
      input.node_id,
      this.createStatements(p, input, now),
    );
    return this.read(
      p,
      input.machine_id,
      input.node_id,
      input.request_id,
      true,
    );
  }
  createStatements(p: Principal, input: TaskPins, now: number) {
    return [
      this.statement(
        `INSERT INTO certificate_tasks(id,owner_id,machine_id,node_id,node_revision,connection_id,connection_revision,server_name,environment,creator_key_hash,state,revision,created_at,expires_at,updated_at)
   SELECT ?,?,m.id,n.id,?,d.id,d.revision,?,?,?,'awaiting_csr',1,?,?,?
   FROM machines m JOIN node_instances n ON n.machine_id=m.id JOIN dns_connections d ON d.owner_id=m.owner_id
   WHERE m.id=? AND n.id=? AND m.owner_id=? AND m.enrollment_state='paired' AND n.archived_at IS NULL AND n.paused=0
   AND (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=?
   AND (d.site_node_id IS NULL OR (d.site_node_id=n.id AND EXISTS(SELECT 1 FROM site_node_dns sd WHERE sd.node_id=n.id AND sd.binding_id=d.id AND sd.name=? AND sd.state='configured'))) AND d.id=? AND d.revision=? AND d.status='active' AND EXISTS(SELECT 1 FROM json_each(d.names) WHERE value=?) ${machineDNSAccess(p, true)}
   ON CONFLICT(id) DO UPDATE SET id=excluded.id WHERE certificate_tasks.owner_id=excluded.owner_id AND certificate_tasks.machine_id=excluded.machine_id AND certificate_tasks.node_id=excluded.node_id AND certificate_tasks.node_revision=excluded.node_revision AND certificate_tasks.connection_id=excluded.connection_id AND certificate_tasks.connection_revision=excluded.connection_revision AND certificate_tasks.server_name=excluded.server_name AND certificate_tasks.environment=excluded.environment AND certificate_tasks.creator_key_hash IS excluded.creator_key_hash AND certificate_tasks.state<>'cancelled' AND certificate_tasks.expires_at>unixepoch()`,
        input.request_id,
        p.id,
        input.node_revision,
        input.server_name,
        input.environment ?? "staging",
        p.kind === "key" ? p.hash : null,
        now,
        now + 3600,
        now,
        input.machine_id,
        input.node_id,
        p.id,
        input.node_revision,
        input.server_name,
        input.connection_id,
        input.connection_revision,
        input.server_name,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      ...this.guard(),
    ];
  }
  async cancel(
    p: Principal,
    machine: string,
    node: string,
    id: string,
    revision: number,
  ) {
    // Cancel before submission, or after verified terminal failure and TXT cleanup.
    // Expiry alone never releases an unknown external operation.
    await this.write(p, "node.certificate_cancelled", node, [
      this.statement(
        `UPDATE certificate_tasks SET revision=revision+CASE WHEN state='cancelled' THEN 0 ELSE 1 END,updated_at=CASE WHEN state='cancelled' THEN updated_at ELSE unixepoch() END,state='cancelled' WHERE id IN (SELECT c.id ${joins} WHERE c.id=? AND c.machine_id=? AND c.node_id=? AND c.owner_id=? AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id ${machineDNSAccess(p, true)}) AND (NOT EXISTS(SELECT 1 FROM certificate_orders o WHERE o.request_id=certificate_tasks.id AND o.state<>'prepared') OR EXISTS(SELECT 1 FROM certificate_orders o JOIN certificate_challenge_operations h ON h.request_id=o.request_id JOIN certificate_txt_operations x ON x.request_id=o.request_id WHERE o.request_id=certificate_tasks.id AND o.state='order_known' AND h.state='authorization_failed' AND h.failure_receipt_json IS NOT NULL AND x.state IN ('cleaned','not_required') AND NOT EXISTS(SELECT 1 FROM certificate_issuance_operations i WHERE i.request_id=o.request_id))) AND ((revision=? AND state IN ('awaiting_csr','csr_ready')) OR (revision=? AND state='cancelled'))`,
        id,
        machine,
        node,
        p.id,
        ...(p.kind === "key" ? [p.hash] : []),
        revision,
        revision + 1,
      ),
      ...this.guard(),
    ]);
  }
  async pending(hash: string, machine: string) {
    try {
      const result = await this.db.batch([
        this.statement(
          `SELECT 1 AS ok FROM machine_credentials a JOIN machines m ON m.id=a.machine_id JOIN members owner ON owner.id=m.owner_id WHERE a.token_hash=? AND a.machine_id=? AND a.revoked_at IS NULL AND m.enrollment_state='paired' AND owner.status='active'`,
          hash,
          machine,
        ),
        this.statement(
          `SELECT c.id AS request_id,c.machine_id,c.node_id,c.node_revision,c.server_name ${joins} WHERE c.machine_id=? AND ${live} AND c.state='awaiting_csr' ORDER BY c.id LIMIT 101`,
          machine,
        ),
      ]);
      if (!result[0].results.length) throw new AppError("authentication_required", 401, "机器凭证已失效。");
      return agentCertificateTasksSchema.parse({
        machine_id: machine,
        items: result.at(-1)!.results,
      });
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("authentication_required", 401, "机器凭证已失效。");
      throw error;
    }
  }
  async agentIntent(hash: string, id: string) {
    const row = await this.statement(
      `SELECT c.id AS request_id,c.machine_id,c.node_id,c.node_revision,c.server_name ${joins} WHERE c.id=? AND ${live} AND c.state IN ('awaiting_csr','csr_ready') AND EXISTS(SELECT 1 FROM machine_credentials a WHERE a.token_hash=? AND a.machine_id=c.machine_id AND a.revoked_at IS NULL)`,
      id,
      hash,
    ).first<CertificateRequestIntent>();
    if (!row)
      throw new AppError("not_found", 404, "证书任务不存在或不可访问。");
    return row;
  }
  async attach(
    hash: string,
    expected: CertificateRequestIntent,
    csr: { csr_pem: string; csr_sha256: string },
  ) {
    // No caller-supplied task revision: only a first matching CSR or exact replay.
    try {
      await this.db.batch([
        this.statement(
          `UPDATE certificate_tasks SET csr_pem=?,csr_sha256=?,revision=revision+CASE WHEN state='awaiting_csr' THEN 1 ELSE 0 END,updated_at=CASE WHEN state='awaiting_csr' THEN unixepoch() ELSE updated_at END,state='csr_ready'
   WHERE id IN(SELECT c.id ${joins} WHERE c.id=? AND c.machine_id=? AND c.node_id=? AND c.node_revision=? AND c.server_name=? AND ${live} AND EXISTS(SELECT 1 FROM machine_credentials a WHERE a.token_hash=? AND a.machine_id=c.machine_id AND a.revoked_at IS NULL)) AND (state='awaiting_csr' OR (state='csr_ready' AND csr_sha256=? AND csr_pem=?))`,
          csr.csr_pem,
          csr.csr_sha256,
          expected.request_id,
          expected.machine_id,
          expected.node_id,
          expected.node_revision,
          expected.server_name,
          hash,
          csr.csr_sha256,
          csr.csr_pem,
        ),
        ...this.guard(),
      ]);
    } catch (e) {
      if (String(e).includes("CHECK constraint failed"))
        throw new AppError("revision_conflict", 409, "证书任务或授权已变化。");
      throw e;
    }
  }
}
