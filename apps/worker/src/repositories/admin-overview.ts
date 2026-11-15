import { machineOperationView } from "./machine-operation-view.ts";
import { operationView } from "./operation-view.ts";
import { sourceAttentionExpression } from "./source-attention.ts";
import { adminOverviewSchema } from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import { requireManager, type Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
export class AdminOverviewRepository extends CircleRepository {
  async overview(p: Principal, now: number, observedAt = now * 1000) {
    requireManager(p);
    const { projection, attention } = operationView(now);
    const machines = machineOperationView(observedAt);
    try {
      const results = await this.db.batch([
        ...this.principalGuard(p),
        ...this.credentialScopeGuard(p, "site:manage"),
        this.statement(
          `SELECT ? AS sampled_at,
          (SELECT COUNT(*) FROM members WHERE status='active') AS active_members,
          (SELECT COUNT(*) FROM members WHERE status='suspended') AS suspended_members,
          (SELECT COUNT(*) FROM invitations WHERE revoked_at IS NULL AND consumed_at IS NULL AND expires_at>? AND (?='owner' OR created_by=?)) AS active_invitations,
          (SELECT COUNT(*) FROM sources WHERE deleted_at IS NULL) AS sources,
          (SELECT COUNT(*) FROM subscriptions) AS subscriptions,
          (SELECT COUNT(*) FROM machines) AS machines,
          (SELECT COUNT(*) FROM machines WHERE enrollment_state='paired') AS paired_machines,
          (SELECT COUNT(*) FROM source_sync_jobs WHERE state IN ('queued','running')) AS sync_pending,
          (SELECT COUNT(*) FROM source_sync_jobs WHERE state='failed' AND finished_at>=?) AS sync_failed_24h,
          (SELECT COUNT(*) FROM sources s LEFT JOIN source_remote r ON r.source_id=s.id LEFT JOIN source_governance g ON g.source_id=s.id WHERE s.deleted_at IS NULL AND (${sourceAttentionExpression}) IS NOT NULL) AS source_attention_count`,
          now,
          now,
          p.role,
          p.id,
          now - 86400,
        ),
        this.statement(
          "SELECT j.id,s.name AS source_name,m.display_name AS owner_name,j.finished_at,j.error_code FROM source_sync_jobs j JOIN sources s ON s.id=j.source_id JOIN members m ON m.id=s.owner_id WHERE j.state='failed' AND j.finished_at>=? ORDER BY j.finished_at DESC,j.id DESC LIMIT 5",
          now - 86400,
        ),
        this.statement(
          `SELECT s.id,s.name,m.display_name AS owner_name,(${sourceAttentionExpression}) AS reason FROM sources s JOIN members m ON m.id=s.owner_id LEFT JOIN source_remote r ON r.source_id=s.id LEFT JOIN source_governance g ON g.source_id=s.id WHERE s.deleted_at IS NULL AND (${sourceAttentionExpression}) IS NOT NULL ORDER BY CASE (${sourceAttentionExpression}) WHEN 'quarantined' THEN 0 WHEN 'review' THEN 1 WHEN 'refresh_blocked' THEN 2 WHEN 'sync_failed' THEN 3 ELSE 4 END,s.id LIMIT 5`,
        ),
        this.statement(
          `SELECT kind,COUNT(*) AS count FROM (${projection}) WHERE ${attention} GROUP BY kind`,
        ),
        this.statement(
          `SELECT id,kind,name,owner_name,state,started_at,finished_at,error_code FROM (${projection}) WHERE ${attention} ORDER BY CASE state WHEN 'unknown' THEN 0 ELSE 1 END,COALESCE(finished_at,started_at,0) DESC,kind,id LIMIT 5`,
        ),
        this.statement(
          `SELECT COUNT(*) AS count FROM (${machines}) WHERE state NOT IN ('reported','idle')`,
        ),
        this.statement(
          `SELECT * FROM (${machines}) WHERE state NOT IN ('reported','idle') ORDER BY CASE state WHEN 'failed' THEN 0 WHEN 'stale' THEN 1 WHEN 'applying' THEN 2 ELSE 3 END,id LIMIT 5`,
        ),
      ]);
      const { source_attention_count, ...metrics } = results.at(-7)!
        .results[0] as Record<string, unknown>;
      return adminOverviewSchema.parse({
        ...metrics,
        machine_attention: {
          count: (results.at(-2)!.results[0] as { count: number }).count,
          items: results.at(-1)!.results,
        },
        operation_attention: {
          counts: {
            sync: 0,
            generation: 0,
            script: 0,
            ...Object.fromEntries(
              (
                results.at(-4)!.results as Array<{
                  kind: string;
                  count: number;
                }>
              ).map((row) => [row.kind, Number(row.count)]),
            ),
          },
          items: results.at(-3)!.results,
        },
        recent_failures: results.at(-6)!.results,
        source_attention: {
          count: source_attention_count,
          items: results.at(-5)!.results,
        },
      });
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("forbidden", 403, "权限已改变。");
      throw error;
    }
  }
}
