import { SourceRefreshScheduleRepository } from "./source-refresh-schedules.ts";
import { SourceSyncRepository } from "./source-sync.ts";
import type { Principal } from "../services/principal.ts";
import type { SourceLifecycleAction } from "@palsproxy/contracts";

// Never return this dependency fingerprint to a caller: it contains private IDs.
const selection = (node = "NULL") =>
  `json_extract(j.value,'$.source_id')=s.id AND (${node} IS NULL OR json_extract(j.value,'$.selector.mode') IN ('all','rules') OR EXISTS(SELECT 1 FROM json_each(j.value,'$.selector.node_ids') WHERE value=${node}))`;
const dependencies = (node = "NULL") =>
  `(SELECT json_group_array(json_object('id',id,'owner_id',owner_id,'revision',revision,'status',status,'fixed',fixed)) FROM (SELECT id,owner_id,revision,status,EXISTS(SELECT 1 FROM json_each(inputs) j WHERE ${selection(node)} AND json_extract(j.value,'$.selector.mode')='fixed') AS fixed FROM subscriptions WHERE EXISTS(SELECT 1 FROM json_each(inputs) j WHERE ${selection(node)}) ORDER BY id))`;
const jobs = `(SELECT json_group_array(json_object('id',id,'state',state)) FROM (SELECT id,state FROM source_sync_jobs WHERE source_id=s.id AND state IN ('queued','running') ORDER BY id))`;
export type SourceImpactSnapshot = {
  revision: number;
  dependencies: string;
  jobs: string;
  managed_nodes: number;
};

export class SourceLifecycleRepository extends SourceSyncRepository {
  readGuard(p: Principal, id: string, writing = false) {
    if (p.kind !== "key") return [];
    const guard = crypto.randomUUID();
    return [
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM api_keys k WHERE k.id=? AND k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value=?) AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.sources.existing_ids') WHERE value=?)) THEN 1 ELSE 0 END",
        guard,
        p.key_id!,
        p.hash,
        writing ? "sources:write" : "sources:read",
        id,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  async impact(p: Principal, id: string, writing = false, nodeId?: string) {
    const result = await this.db.batch([
      ...this.principalGuard(p),
      ...this.readGuard(p, id, writing),
      this.statement(
        `WITH target(node_id) AS (SELECT ?) SELECT s.revision,${dependencies("(SELECT node_id FROM target)")} AS dependencies,${jobs} AS jobs,(SELECT COUNT(*) FROM source_managed_nodes WHERE source_id=s.id) AS managed_nodes FROM sources s WHERE s.id=? AND s.owner_id=? AND s.deleted_at IS NULL`,
        nodeId ?? null,
        id,
        p.id,
      ),
      this.statement(
        `WITH target(node_id) AS (SELECT ?) SELECT sub.id,sub.name,sub.status FROM subscriptions sub JOIN sources s ON s.id=? AND s.owner_id=? AND s.deleted_at IS NULL WHERE sub.owner_id=? AND EXISTS(SELECT 1 FROM json_each(sub.inputs) j WHERE ${selection("(SELECT node_id FROM target)")}) ${p.kind === "key" ? "AND EXISTS(SELECT 1 FROM api_keys k WHERE k.id=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='subscriptions:read') AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.subscriptions.existing_ids') WHERE value=sub.id))" : ""} ORDER BY sub.id LIMIT 50`,
        nodeId ?? null,
        id,
        p.id,
        p.id,
        ...(p.kind === "key" ? [p.key_id!] : []),
      ),
    ]);
    return {
      snapshot: result.at(-2)!.results[0] as SourceImpactSnapshot | undefined,
      own: result.at(-1)!.results as {
        id: string;
        name: string;
        status: "active" | "paused";
      }[],
    };
  }
  dependencyGuard(
    p: Principal,
    id: string,
    revision: number,
    snapshot: SourceImpactSnapshot,
    nodeId?: string,
  ) {
    const guard = crypto.randomUUID();
    return [
      this.statement(
        `WITH target(node_id) AS (SELECT ?) INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM sources s WHERE s.id=? AND s.owner_id=? AND s.revision=? AND s.deleted_at IS NULL AND ${dependencies("(SELECT node_id FROM target)")}=? AND ${jobs}=?) THEN 1 ELSE 0 END`,
        nodeId ?? null,
        guard,
        id,
        p.id,
        revision,
        snapshot.dependencies,
        snapshot.jobs,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  lifecycle(
    p: Principal,
    id: string,
    revision: number,
    action: SourceLifecycleAction,
    snapshot: SourceImpactSnapshot,
  ) {
    const assignment: Record<SourceLifecycleAction, string> = {
      pause_refresh: "refresh_paused=1",
      resume_refresh: "refresh_paused=0",
      pause_distribution: "distribution_paused=1",
      resume_distribution: "distribution_paused=0",
      archive: "status='archived'",
      restore: "status='active'",
      delete: "deleted_at=?",
    };
    return this.write(p, "source." + action, id, [
      ...this.sourceWriteGuard(p, id),
      ...this.dependencyGuard(p, id, revision, snapshot),
      this.statement(
        `UPDATE sources SET ${assignment[action]},revision=revision+1 WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL`,
        ...(action === "delete" ? [new Date().toISOString()] : []),
        id,
        p.id,
        revision,
      ),
      ...this.guard(),
      ...this.cancelJobs(id, "source_state_changed"),
      ...(action === "pause_distribution" || action === "resume_distribution"
        ? []
        : new SourceRefreshScheduleRepository(this.db).reconcile(id)),
      this.statement(
        "UPDATE node_instances SET sharing_managed=1 WHERE id IN (SELECT node_id FROM source_managed_nodes WHERE source_id=?)",
        id,
      ),
    ]);
  }
}
