import { AuthRepository } from "./auth.ts";
import type { SiteDNSExecution } from "../services/site-dns-execution.ts";
export type SiteDNSTask = SiteDNSExecution & {
  node_id: string;
  binding_id: string;
  instance_id: string;
  revision: number;
  expectation_revision: number | null;
  operation_kind: "create" | "update";
  operation_id: string | null;
  records: string;
};
const active = `EXISTS(SELECT 1 FROM node_instances n JOIN machines m ON m.id=n.machine_id JOIN members u ON u.id=m.owner_id WHERE n.id=site_node_dns.node_id AND n.archived_at IS NULL AND m.enrollment_state='paired' AND u.status='active')`;
export class SiteDNSRepository extends AuthRepository {
  async cleanupCandidates(instance: string, zone: string, limit = 10) {
    const result = await this.statement(
      "SELECT d.* FROM site_node_dns d JOIN node_instances n ON n.id=d.node_id WHERE d.instance_id=? AND d.zone_id=? AND n.archived_at IS NOT NULL AND d.state IN ('configured','cleaning') ORDER BY d.last_attempt_at LIMIT ?",
      instance,
      zone,
      limit,
    ).all();
    return result.results as Array<{
      node_id: string;
      name: string;
      binding_id: string;
      instance_id: string;
      zone_id: string;
      zone_name: string;
      records: string;
      state: string;
      revision: number;
      cleanup_id: string | null;
    }>;
  }
  async claimCleanup(node: string, revision: number, id: string) {
    return (
      (
        await this.statement(
          "UPDATE site_node_dns SET state='cleaning',cleanup_id=?,revision=revision+1 WHERE node_id=? AND revision=? AND state='configured' AND EXISTS(SELECT 1 FROM node_instances WHERE id=site_node_dns.node_id AND archived_at IS NOT NULL)",
          id,
          node,
          revision,
        ).run()
      ).meta.changes === 1
    );
  }
  async finishCleanup(node: string, revision: number, state: string) {
    await this.statement(
      "UPDATE site_node_dns SET state=?,revision=revision+1 WHERE node_id=? AND revision=?",
      state,
      node,
      revision,
    ).run();
  }
  async pending(instance: string, zone: string, limit = 10) {
    const rows = await this.statement(
      `SELECT d.*,e.revision AS expectation_revision,e.ipv4,e.ipv6 FROM site_node_dns d LEFT JOIN node_dns_expectations e ON e.node_id=d.node_id WHERE d.instance_id=? AND d.zone_id=? AND d.state IN ('waiting_address','pending','submitting','unconfirmed') AND EXISTS(SELECT 1 FROM node_instances n JOIN machines m ON m.id=n.machine_id JOIN members u ON u.id=m.owner_id WHERE n.id=d.node_id AND n.archived_at IS NULL AND m.enrollment_state='paired' AND u.status='active') AND (d.operation_kind='update' OR d.state IN ('submitting','unconfirmed') OR (e.node_revision=(SELECT MAX(revision) FROM node_config_versions WHERE node_id=d.node_id AND sealed=1) AND json_array_length(e.ipv4)+json_array_length(e.ipv6)>0)) ORDER BY d.last_attempt_at,d.created_at LIMIT ?`,
      instance,
      zone,
      limit,
    ).all();
    return rows.results.map((row) => ({
      ...row,
      id: row.operation_id ?? row.binding_id,
      intent: JSON.parse(String(row.intent)),
      ipv4: JSON.parse(
        String(
          row.operation_kind === "update"
            ? row.desired_ipv4
            : (row.ipv4 ?? "[]"),
        ),
      ),
      ipv6: JSON.parse(
        String(
          row.operation_kind === "update"
            ? row.desired_ipv6
            : (row.ipv6 ?? "[]"),
        ),
      ),
    })) as SiteDNSTask[];
  }
  async attempted(task: Pick<SiteDNSTask,"node_id">) {
    await this.statement(
      "UPDATE site_node_dns SET last_attempt_at=? WHERE node_id=?",
      Date.now(),
      task.node_id,
    ).run();
  }
  async activate(task: SiteDNSTask) {
    return (
      (
        await this.statement(
          `UPDATE site_node_dns SET state='pending',revision=revision+1 WHERE node_id=? AND revision=? AND state='waiting_address' AND ${active}`,
          task.node_id,
          task.revision,
        ).run()
      ).meta.changes === 1
    );
  }
  async claim(task: SiteDNSTask, intent: unknown, fingerprint: string) {
    return (
      (
        await this.statement(
          `UPDATE site_node_dns SET state='submitting',intent=?,authority_fingerprint=?,revision=revision+1 WHERE node_id=? AND revision=? AND state='pending' AND EXISTS(SELECT 1 FROM node_dns_expectations e WHERE e.node_id=site_node_dns.node_id AND e.revision=? AND e.node_revision=(SELECT MAX(revision) FROM node_config_versions WHERE node_id=e.node_id AND sealed=1)) AND ${active}`,
          JSON.stringify(intent),
          fingerprint,
          task.node_id,
          task.revision,
          task.expectation_revision,
        ).run()
      ).meta.changes === 1
    );
  }
  async claimUpdate(task: SiteDNSTask, intent: unknown) {
    return (
      (
        await this.statement(
          `UPDATE site_node_dns SET state='submitting',intent=?,revision=revision+1 WHERE node_id=? AND revision=? AND state='pending' AND operation_kind='update' AND ${active}`,
          JSON.stringify(intent),
          task.node_id,
          task.revision,
        ).run()
      ).meta.changes === 1
    );
  }
  async authorized(task: SiteDNSTask) {
    return !!(await this.statement(
      `SELECT node_id FROM site_node_dns WHERE node_id=? AND state IN ('submitting','unconfirmed') AND ${active}`,
      task.node_id,
    ).first());
  }
  async finish(task: SiteDNSTask, state: string, records: unknown) {
    await this.statement(
      `UPDATE site_node_dns SET state=?,records=CASE WHEN ?='configured' THEN ? ELSE records END,revision=revision+1 WHERE node_id=? AND revision=?`,
      state,
      state,
      JSON.stringify(records),
      task.node_id,
      task.revision,
    ).run();
  }
}
