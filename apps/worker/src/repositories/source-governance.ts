import {sourceAttentionExpression} from "./source-attention.ts";
import {
  managedSourceListSchema,
  type SourceGovernanceInput,
} from "@palsproxy/contracts";
import { SourceRepository } from "./sources.ts";
import { SourceRefreshScheduleRepository } from "./source-refresh-schedules.ts";
import { requireManager, type Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
export class SourceGovernanceRepository extends SourceRepository {
  async listManaged(p: Principal, cursor = "", q = "", state = "", attention = "", sourceId = "") {
    requireManager(p);
    try {
      const results = await this.db.batch([
        ...this.principalGuard(p),
        ...this.credentialScopeGuard(p, "site:manage"),
        this.statement(
          `SELECT s.id,s.name,s.owner_id,m.display_name AS owner_name,s.kind,s.visibility,s.status,s.revision,s.refresh_paused,s.distribution_paused,
      r.last_error AS error_code,g.state AS governance_state,g.reason,g.updated_at
      FROM sources s JOIN members m ON m.id=s.owner_id LEFT JOIN source_remote r ON r.source_id=s.id LEFT JOIN source_governance g ON g.source_id=s.id
      WHERE s.deleted_at IS NULL AND s.id>? AND (?='' OR instr(lower(s.name),lower(?))>0 OR instr(lower(m.display_name),lower(?))>0)
      AND (?='' OR COALESCE(g.state,'clear')=?) AND (?='' OR s.id=?)
      AND (?='' OR (?='any' AND (${sourceAttentionExpression}) IS NOT NULL) OR (${sourceAttentionExpression})=?) ORDER BY s.id LIMIT 51`,
          cursor,
          q,
          q,
          q,
          state,
          state,
          sourceId,sourceId,attention,attention,attention,
        ),
      ]);
      const rows = results.at(-1)!.results as Record<string, unknown>[];
      return managedSourceListSchema.parse({
        items: rows
          .slice(0, 50)
          .map(
            ({
              governance_state,
              reason,
              updated_at,
              refresh_paused,
              distribution_paused,
              ...row
            }) => ({
              ...row,
              refresh_paused: !!refresh_paused,
              distribution_paused: !!distribution_paused,
              governance: governance_state
                ? { state: governance_state, reason, updated_at }
                : null,
            }),
          ),
        next_cursor: rows.length > 50 ? rows[49].id : null,
      });
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("forbidden", 403, "资源治理权限已改变。");
      throw error;
    }
  }
  async govern(
    p: Principal,
    id: string,
    revision: number,
    input: SourceGovernanceInput,
  ) {
    requireManager(p);
    const quarantine = input.action === "quarantine";
    await this.write(
      p,
      "source." + (quarantine ? "quarantined" : "quarantine_released"),
      id,
      [
        ...this.credentialScopeGuard(p, "site:manage"),
        this.statement(
          `UPDATE sources SET refresh_paused=1,distribution_paused=1,revision=revision+1 WHERE id=? AND revision=? AND deleted_at IS NULL
      AND ${quarantine ? "NOT EXISTS(SELECT 1 FROM source_governance g WHERE g.source_id=sources.id AND g.state='quarantined')" : "EXISTS(SELECT 1 FROM source_governance g WHERE g.source_id=sources.id AND g.state='quarantined')"}`,
          id,
          revision,
        ),
        ...this.guard(),
        this.statement(
          `INSERT INTO source_governance(source_id,state,reason,snapshot_id,updated_by,updated_at)
      SELECT id,?,?,snapshot_id,?,unixepoch() FROM sources WHERE id=?
      ON CONFLICT(source_id) DO UPDATE SET state=excluded.state,reason=excluded.reason,snapshot_id=excluded.snapshot_id,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,
          quarantine ? "quarantined" : "review",
          input.reason,
          p.id,
          id,
        ),
        ...this.cancelJobs(id, "source_quarantined"),
        ...new SourceRefreshScheduleRepository(this.db).reconcile(id),
        this.statement(
          `UPDATE subscription_generation_state SET status='pending',checked_revision=NULL,checked_at=NULL,error_code=NULL,fingerprint=NULL,output_ciphertext=NULL,lease_token=NULL,lease_revision=NULL,lease_until=0,due_at=0
     WHERE subscription_id IN (SELECT sub.id FROM subscriptions sub,json_each(sub.inputs) j WHERE json_extract(j.value,'$.source_id')=?)`,
          id,
        ),
        this.statement(
          "UPDATE node_instances SET sharing_managed=1 WHERE id IN (SELECT node_id FROM source_managed_nodes WHERE source_id=?)",
          id,
        ),
      ],
    );
  }
}
