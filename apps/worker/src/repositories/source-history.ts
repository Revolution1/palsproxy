import { sourceHistoryResponseSchema } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { sourceSyncCall } from "./postgres/source-sync.ts";
import { SourceRepository } from "./sources.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
export class SourceHistoryRepository extends SourceRepository {
  async listHistory(p: Principal, id: string, time: string, key: string) {
    const guard = crypto.randomUUID();
    try {
      const result = await this.db.batch([
        ...this.principalGuard(p),
        ...this.readGuard(p, id),
        this.statement(
          "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM sources WHERE id=? AND owner_id=? AND deleted_at IS NULL) THEN 1 ELSE 0 END",
          guard,
          id,
          p.id,
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        this.statement(
          `WITH history AS (
      SELECT 'event:'||id AS id,'operation' AS kind,action,created_at,NULL AS state,NULL AS error_code FROM audit_events WHERE (resource_id=? AND action LIKE 'source.%' AND NOT EXISTS(SELECT 1 FROM source_sync_jobs j WHERE j.id=audit_events.id)) OR (action IN ('node.configuration_published','node.archived','node.paused','node.resumed','agent.node_members_reconciled') AND resource_id IN (SELECT node_id FROM source_managed_nodes WHERE source_id=? UNION SELECT n.id FROM node_instances n JOIN machine_managed_sources b ON b.machine_id=n.machine_id WHERE b.source_id=?))
      UNION ALL SELECT 'sync:'||id,'sync','source.sync_'||state,strftime('%Y-%m-%dT%H:%M:%fZ',finished_at,'unixepoch'),state,error_code FROM source_sync_jobs WHERE source_id=? AND state IN ('succeeded','failed','cancelled')
    ) SELECT * FROM history WHERE ?='' OR created_at<? OR (created_at=? AND id<?) ORDER BY created_at DESC,id DESC LIMIT 51`,
          id,
          id,
          id,
          id,
          time,
          time,
          time,
          key,
        ),
      ]);
      return result.at(-1)!.results;
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "来源或授权已改变，请重试。",
        );
      throw error;
    }
  }
}

export function sourceHistoryStore(
  env: Bindings,
): Pick<SourceHistoryRepository, "listHistory"> {
  if (env.DATABASE_PROVIDER !== "postgres")
    return new SourceHistoryRepository(env.DB);
  return {
    listHistory: (principal, id, time, key) =>
      sourceSyncCall(
        env,
        "source_history",
        { principal, id, time, key },
        sourceHistoryResponseSchema.shape.items,
      ),
  };
}
