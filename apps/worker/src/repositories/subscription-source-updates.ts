import { SubscriptionHistoryRepository } from "./subscription-history.ts";
import { sourceReadAccess } from "./source-access.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";

/** Current authorized dependencies, not a claim about which configuration a client received. */
export class SubscriptionSourceUpdatesRepository extends SubscriptionHistoryRepository {
  async listUpdates(
    p: Principal,
    id: string,
    revision: number,
    time: number,
    key: number,
  ) {
    const access = sourceReadAccess(p);
    const scopeGuard = crypto.randomUUID();
    try {
      const results = await this.db.batch([
        ...this.readGuards(p, id, revision),
        ...(p.kind === "key"
          ? [
              this.statement(
                "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM api_keys k,json_each(k.scopes) scope WHERE k.token_hash=? AND scope.value='sources:read') THEN 1 ELSE 0 END",
                scopeGuard,
                p.hash,
              ),
              this.statement(
                "DELETE FROM auth_transaction_guards WHERE id=?",
                scopeGuard,
              ),
            ]
          : []),
        this.statement(
          `WITH recent AS (
          SELECT j.rowid AS sequence,j.id,j.source_id,s.name AS source_name,j.refresh_generation,j.state,j.finished_at,j.error_code,j.previous_snapshot_id,j.result_snapshot_id
          FROM source_sync_jobs j JOIN sources s ON s.id=j.source_id JOIN members m ON m.id=s.owner_id
          WHERE j.state IN ('succeeded','failed','cancelled') AND j.finished_at IS NOT NULL
          AND s.id IN (SELECT json_extract(value,'$.source_id') FROM subscriptions sub,json_each(sub.inputs) WHERE sub.id=? AND sub.owner_id=?)
          AND ${access.sql}
          ${p.kind === "key" ? "AND EXISTS(SELECT 1 FROM api_keys k,json_each(k.resource_policy,'$.sources.existing_ids') grants WHERE k.token_hash=? AND grants.value=s.id)" : ""}
          AND (?=0 OR (j.finished_at,j.rowid)<(?,?))
          ORDER BY j.finished_at DESC,j.rowid DESC LIMIT 51
        ) SELECT r.*,a.safe_nodes AS before_nodes,b.safe_nodes AS after_nodes
          FROM recent r LEFT JOIN source_snapshots a ON a.id=r.previous_snapshot_id AND a.source_id=r.source_id
          LEFT JOIN source_snapshots b ON b.id=r.result_snapshot_id AND b.source_id=r.source_id
          ORDER BY r.finished_at DESC,r.sequence DESC`,
          id,
          p.id,
          ...access.args,
          ...(p.kind === "key" ? [p.hash] : []),
          time,
          time,
          key,
        ),
      ]);
      return results.at(-1)!.results as {
        sequence: number;
        id: string;
        source_id: string;
        source_name: string;
        refresh_generation: number | null;
        state: "succeeded" | "failed" | "cancelled";
        finished_at: number;
        error_code: string | null;
        before_nodes: string | null;
        after_nodes: string | null;
      }[];
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "订阅或权限已改变，请刷新。",
        );
      throw error;
    }
  }
}
