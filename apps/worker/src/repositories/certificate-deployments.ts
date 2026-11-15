import { certificateProgress } from "../domain/certificate-progress.ts";
import { certificateProgressSchema } from "@palsproxy/contracts";
import { certificateLoading } from "../domain/certificate-loading.ts";
import type { Machine } from "@palsproxy/contracts";
import { certificateDeploymentSchema } from "@palsproxy/contracts";
import { AppError } from "../services/errors.ts";
import {
  CertificateStageRepository,
  certificateAccess as machineDNSAccess,
} from "./certificate-stage-access.ts";
import {
  certificateTaskJoins as joins,
  certificateTaskLive as live,
} from "./certificate-task-access.ts";

import {
  certificateOwner,
  type CertificateActor,
} from "../domain/certificate-workflow.ts";

// Deployments bind received material to a configuration revision. They are not
// listener acknowledgements, and expiry of a preparation task does not undo them.
export class CertificateDeploymentsRepository extends CertificateStageRepository {
  private async facts(
    p: CertificateActor,
    machine: string,
    node: string,
    request: string,
    write = false,
  ) {
    const result = await this.db.batch<Record<string, unknown>>([
      ...this.principalGuard(p),
      this.statement(
        `SELECT c.id AS request_id,c.machine_id,c.node_id,c.node_revision,r.received_at,e.desired_revision,e.created_at,c.state AS task_state,
      CASE WHEN ${live} AND c.state<>'cancelled' THEN 1 ELSE 0 END AS authorization_current,
      (SELECT state FROM certificate_orders WHERE request_id=c.id) AS order_state,
      (SELECT state FROM certificate_txt_operations WHERE request_id=c.id) AS txt_state,
      (SELECT state FROM certificate_challenge_operations WHERE request_id=c.id) AS challenge_state,
      (SELECT state FROM certificate_issuance_operations WHERE request_id=c.id) AS issuance_state,r.csr_sha256,r.fingerprint_sha256,
      m.enrollment_state,runtime.heartbeat,runtime.last_received_at,m.desired_revision AS current_desired_revision,
      (SELECT payload FROM machine_presence_runtime WHERE machine_id=m.id) AS presence,
      CASE WHEN s.request_id=c.id THEN 1 ELSE 0 END AS selected,
      CASE WHEN s.request_id=c.id THEN COALESCE(s.member_revision,c.node_revision) ELSE c.node_revision END AS effective_node_revision,
      CASE WHEN n.archived_at IS NULL AND n.paused=0 AND m.enrollment_state='paired' AND (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=CASE WHEN s.request_id=c.id THEN COALESCE(s.member_revision,c.node_revision) ELSE c.node_revision END THEN 1 ELSE 0 END AS configuration_current
      ${joins} JOIN machine_runtime runtime ON runtime.id=m.id LEFT JOIN certificate_receipts r ON r.request_id=c.id LEFT JOIN certificate_deployments e ON e.request_id=c.id LEFT JOIN node_certificate_selections s ON s.node_id=c.node_id
      WHERE c.id=? AND c.machine_id=? AND c.node_id=? AND c.owner_id=? AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id ${machineDNSAccess(p, write)}`,
        request,
        machine,
        node,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    const row = result.at(-1)!.results[0];
    if (!row)
      throw new AppError("not_found", 404, "证书部署记录不存在或不可访问。");
    return row;
  }
  async read(
    p: CertificateActor,
    machine: string,
    node: string,
    request: string,
    write = false,
    now = Date.now(),
  ) {
    return projectCertificateDeployment(
      await this.facts(p, machine, node, request, write),
      now,
    );
  }
  // Internal snapshot for atomic completion; never returned by a public route.
  async completionEvidence(
    p: CertificateActor,
    machine: string,
    node: string,
    request: string,
  ) {
    const row = await this.facts(p, machine, node, request, true);
    return {
      projection: projectCertificateDeployment(row, Date.now()),
      presence: row.presence as string | null,
      heartbeat: row.heartbeat as string | null,
      last_received_at: row.last_received_at as string | null,
      desired_revision: Number(row.current_desired_revision),
    };
  }
  async progress(
    p: CertificateActor,
    machine: string,
    node: string,
    request: string,
    now = Date.now(),
  ) {
    const row = await this.facts(p, machine, node, request);
    return projectCertificateProgress(row, now);
  }
  async select(
    p: CertificateActor,
    machine: string,
    node: string,
    request: string,
    revision: number,
  ) {
    await this.write(
      p,
      "node.certificate_selected",
      p.kind === "certificate_workflow" ? request : node,
      [
        this.statement(
          `UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=? AND revision=? AND EXISTS(SELECT 1 ${joins} JOIN certificate_receipts r ON r.request_id=c.id WHERE c.id=? AND c.machine_id=machines.id AND c.node_id=? AND c.owner_id=? AND c.state='csr_ready' AND ${live} ${machineDNSAccess(p, true)} AND NOT EXISTS(SELECT 1 FROM certificate_deployments existing WHERE existing.request_id=c.id))`,
          machine,
          revision,
          request,
          node,
          certificateOwner(p),
          ...(p.kind === "key" ? [p.hash] : []),
        ),
        ...this.guard(),
        this.statement(
          `INSERT INTO certificate_deployments(request_id,machine_id,node_id,node_revision,desired_revision,created_at) SELECT c.id,c.machine_id,c.node_id,c.node_revision,m.desired_revision,unixepoch() FROM certificate_tasks c JOIN machine_runtime m ON m.id=c.machine_id WHERE c.id=? AND c.machine_id=? AND c.node_id=?`,
          request,
          machine,
          node,
        ),
        ...this.guard(),
        this.statement(
          `INSERT INTO node_certificate_selections(node_id,request_id) VALUES(?,?) ON CONFLICT(node_id) DO UPDATE SET request_id=excluded.request_id,member_revision=NULL`,
          node,
          request,
        ),
        ...this.guard(),
      ],
    );
  }
}

export function projectCertificateDeployment(
  row: Record<string, unknown>,
  now: number,
) {
  return certificateDeploymentSchema.parse({
    request_id: row.request_id,
    machine_id: row.machine_id,
    node_id: row.node_id,
    node_revision: row.node_revision,
    received_at: row.received_at,
    loading: certificateLoading(
      {
        machine: {
          enrollment_state: row.enrollment_state as Machine["enrollment_state"],
          heartbeat: row.heartbeat ? JSON.parse(String(row.heartbeat)) : null,
          last_received_at: row.last_received_at as string | null,
          desired_revision: Number(row.current_desired_revision),
        },
        payload: row.presence ? JSON.parse(String(row.presence)) : null,
        request: String(row.request_id),
        node: String(row.node_id),
        revision: Number(row.effective_node_revision),
        csr: row.csr_sha256 as string | null,
        fingerprint: row.fingerprint_sha256 as string | null,
        selected: !!row.selected,
        configurationCurrent: !!row.configuration_current,
      },
      now,
    ),
    deployment:
      row.desired_revision === null
        ? null
        : {
            desired_revision: row.desired_revision,
            created_at: row.created_at,
            selected: !!row.selected,
            configuration_current: !!row.configuration_current,
          },
  });
}

export function projectCertificateProgress(
  row: Record<string, unknown>,
  now: number,
) {
  const deployment = projectCertificateDeployment(row, now);
  return certificateProgressSchema.parse({
    request_id: row.request_id,
    machine_id: row.machine_id,
    node_id: row.node_id,
    node_revision: row.node_revision,
    ...certificateProgress(
      {
        task_state: String(row.task_state),
        authorization_current: !!row.authorization_current,
        order_state: row.order_state as string | null,
        txt_state: row.txt_state as string | null,
        challenge_state: row.challenge_state as string | null,
        issuance_state: row.issuance_state as string | null,
      },
      deployment,
    ),
    loading: deployment.loading,
  });
}
