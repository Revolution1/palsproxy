import {
  sourceUsageResponseSchema,
  sourceUsageBatchResponseSchema,
  type SourceUsageBatchInput,
} from "@palsproxy/contracts";
import {
  DistributionRepository,
  type AccountObservation,
} from "./distribution.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
import { nowSeconds } from "../services/auth.ts";

type SourceState = {
  revision: number;
  kind: "manual" | "subscription_url" | "managed";
};

// Queries return only source-owner usage metadata, never subscription names or IP identities.
const sourceSelection = `SELECT s.id,s.owner_id,s.kind,s.revision,s.visibility,s.sharing,s.status,s.distribution_paused,
    CASE WHEN s.kind='managed' THEN (SELECT COUNT(*) FROM source_managed_nodes b JOIN node_instances n ON n.id=b.node_id WHERE b.source_id=s.id AND n.archived_at IS NULL AND n.paused=0)
    ELSE (SELECT json_array_length(safe_nodes) FROM source_snapshots WHERE id=s.snapshot_id AND source_id=s.id) END AS node_count
  FROM sources s WHERE s.id IN (SELECT value FROM json_each(?))`;
const usage = `WITH source AS (${sourceSelection}
), refs AS (
  SELECT owner_id AS member_id,SUM(status='active') AS active_subscriptions,SUM(status='paused') AS paused_subscriptions
  FROM subscriptions WHERE EXISTS(SELECT 1 FROM json_each(inputs) j WHERE json_extract(j.value,'$.source_id')=(SELECT id FROM source)) GROUP BY owner_id
), recipients AS (
  SELECT member_id FROM refs UNION SELECT member_id FROM source_usage_summaries WHERE source_id=(SELECT id FROM source)
), paths AS (
  SELECT r.member_id,m.display_name,m.status AS member_status,COALESCE(refs.active_subscriptions,0) AS active_subscriptions,COALESCE(refs.paused_subscriptions,0) AS paused_subscriptions,
    u.first_distributed_at,u.last_distributed_at,COALESCE(u.distribution_count,0) AS distribution_count,
    r.member_id=s.owner_id AS is_owner,
    r.member_id IN (SELECT value FROM json_each(s.sharing,'$.excluded_member_ids')) AS excluded,
    (SELECT json_group_array(json_object('id',id,'name',name)) FROM (SELECT g.id,g.name FROM source_group_grants sg JOIN member_group_members gm ON gm.group_id=sg.group_id AND gm.member_id=sg.member_id JOIN member_groups g ON g.id=sg.group_id WHERE sg.source_id=s.id AND sg.member_id=r.member_id AND g.status='active' ORDER BY g.id)) AS groups_json
  FROM recipients r JOIN members m ON m.id=r.member_id LEFT JOIN refs ON refs.member_id=r.member_id LEFT JOIN source_usage_summaries u ON u.source_id=(SELECT id FROM source) AND u.member_id=r.member_id CROSS JOIN source s
), annotated AS (
  SELECT p.*,
    CASE WHEN member_status<>'active' THEN json_object('kind','none')
      WHEN is_owner THEN json_object('kind','owner') WHEN excluded THEN json_object('kind','none')
      WHEN s.visibility='circle' THEN json_object('kind','circle')
      WHEN s.visibility='groups' AND json_array_length(groups_json)>0 THEN json_object('kind','groups','groups',json(groups_json))
      ELSE json_object('kind','none') END AS authorization_json,
    CASE WHEN member_status<>'active' THEN 'member_inactive'
      WHEN s.status<>'active' THEN 'source_archived' WHEN s.distribution_paused=1 THEN 'distribution_paused'
      WHEN is_owner THEN 'available' WHEN excluded THEN 'excluded' WHEN s.visibility='private' THEN 'private'
      WHEN s.visibility='circle' OR (s.visibility='groups' AND json_array_length(groups_json)>0) THEN 'available'
      ELSE 'group_not_approved' END AS access_reason
  FROM paths p CROSS JOIN source s
), usage AS (
  SELECT member_id,display_name,active_subscriptions,paused_subscriptions,first_distributed_at,last_distributed_at,distribution_count,authorization_json,access_reason,(excluded AND NOT is_owner) AS is_excluded,
    CASE WHEN access_reason='available' THEN 'available' ELSE 'unavailable' END AS current_access FROM annotated
)`;

const summaryQuery = `WITH source AS (${sourceSelection}), refs AS (
  SELECT s.id AS source_id, sub.owner_id AS member_id, SUM(sub.status='active') AS active_subscriptions, SUM(sub.status='paused') AS paused_subscriptions
  FROM source s JOIN subscriptions sub ON EXISTS(SELECT 1 FROM json_each(sub.inputs) j WHERE json_extract(j.value,'$.source_id')=s.id)
  GROUP BY s.id, sub.owner_id
), recipients AS (
  SELECT source_id,member_id FROM refs UNION SELECT u.source_id,u.member_id FROM source_usage_summaries u JOIN source s ON s.id=u.source_id
), totals AS (
  SELECT r.source_id, COUNT(*) AS total_members,
    SUM(COALESCE(refs.active_subscriptions,0)+COALESCE(refs.paused_subscriptions,0)>0) AS bound_members,
    SUM(COALESCE(u.distribution_count,0)>0) AS distributed_members,
    SUM(COALESCE(refs.active_subscriptions,0)+COALESCE(refs.paused_subscriptions,0)>0 AND COALESCE(u.distribution_count,0)=0) AS bound_never_distributed_members,
    SUM(COALESCE(refs.active_subscriptions,0)) AS active_subscriptions, SUM(COALESCE(refs.paused_subscriptions,0)) AS paused_subscriptions,
    MAX(u.last_distributed_at) AS last_distributed_at
  FROM recipients r JOIN members m ON m.id=r.member_id LEFT JOIN refs ON refs.source_id=r.source_id AND refs.member_id=r.member_id
  LEFT JOIN source_usage_summaries u ON u.source_id=r.source_id AND u.member_id=r.member_id GROUP BY r.source_id
) SELECT s.id AS source_id,s.kind AS source_kind,s.revision AS source_revision,s.visibility,s.status AS source_status,s.distribution_paused,s.node_count,
  totals.last_distributed_at, COALESCE(totals.total_members,0) AS total_members, COALESCE(totals.bound_members,0) AS bound_members,
  COALESCE(totals.distributed_members,0) AS distributed_members,COALESCE(totals.bound_never_distributed_members,0) AS bound_never_distributed_members,
  COALESCE(totals.active_subscriptions,0) AS active_subscriptions,COALESCE(totals.paused_subscriptions,0) AS paused_subscriptions
  FROM source s LEFT JOIN totals ON totals.source_id=s.id ORDER BY s.id`;

export class SourceUsageReader extends DistributionRepository {
  ownerGuard(p: Principal, sourceId: string, revision?: number) {
    const guard = crypto.randomUUID();
    return [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM sources WHERE id=? AND owner_id=? AND deleted_at IS NULL ${revision === undefined ? "" : "AND revision=?"}) THEN 1 ELSE 0 END`,
        guard,
        sourceId,
        p.id,
        ...(revision === undefined ? [] : [revision]),
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  async readUsageSource(p: Principal, id: string) {
    const results = await this.db.batch([
      ...this.principalGuard(p),
      ...this.scopeGuard(p, [id], "sharing:usage:read"),
      ...this.ownerGuard(p, id),
      this.statement(
        "SELECT revision,kind FROM sources WHERE id=? AND owner_id=? AND deleted_at IS NULL",
        id,
        p.id,
      ),
    ]);
    return results.at(-1)!.results[0] as SourceState;
  }
  async readUsagePage(
    p: Principal,
    id: string,
    cursor: string,
    source: SourceState,
    observation: AccountObservation | null,
  ) {
    return this.db.batch([
      ...this.principalGuard(p),
      ...this.scopeGuard(p, [id], "sharing:usage:read"),
      ...this.ownerGuard(p, id, source.revision),
      ...(observation ? this.observationGuard(observation) : []),
      this.statement(
        `${usage} SELECT * FROM usage WHERE member_id>? ORDER BY member_id LIMIT 51`,
        JSON.stringify([id]),
        cursor,
      ),
      this.statement(summaryQuery, JSON.stringify([id])),
    ]);
  }
  private summaryGuards(
    p: Principal,
    sources: SourceUsageBatchInput["sources"],
  ) {
    const guard = crypto.randomUUID();
    return [
      ...this.principalGuard(p),
      ...this.scopeGuard(
        p,
        sources.map((source) => source.id),
        "sharing:usage:read",
      ),
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN NOT EXISTS(SELECT 1 FROM json_each(?) target WHERE NOT EXISTS(SELECT 1 FROM sources s WHERE s.id=json_extract(target.value,'$.id') AND s.revision=json_extract(target.value,'$.revision') AND s.owner_id=? AND s.deleted_at IS NULL)) THEN 1 ELSE 0 END",
        guard,
        JSON.stringify(sources),
        p.id,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  async readSummaryBatch(
    p: Principal,
    sources: SourceUsageBatchInput["sources"],
    observations: Map<string, AccountObservation>,
  ) {
    // One shared graph revision and unique group guards avoid repeated account checks.
    const groups = new Map(
      [...observations.values()].flatMap((observation) =>
        observation.groups.map((group) => [group.id, group] as const),
      ),
    );
    const observation = observations.values().next().value;
    return this.db.batch([
      ...this.summaryGuards(p, sources),
      ...(observation
        ? this.observationGuard({
            ...observation,
            groups: [...groups.values()],
          })
        : []),
      this.statement(
        summaryQuery,
        JSON.stringify(sources.map((source) => source.id)),
      ),
    ]);
  }
  async summaries(p: Principal, sources: SourceUsageBatchInput["sources"]) {
    try {
      const initial = await this.db.batch([
        ...this.summaryGuards(p, sources),
        this.statement(
          "SELECT id,kind FROM sources WHERE id IN (SELECT value FROM json_each(?))",
          JSON.stringify(sources.map((source) => source.id)),
        ),
      ]);
      const rows = initial.at(-1)!.results as { id: string; kind: string }[];
      const bindings = await this.groupsForSources(
        rows
          .filter((source) => source.kind !== "managed")
          .map((source) => source.id),
      );
      if (
        bindings.length !==
          rows.filter((source) => source.kind !== "managed").length ||
        bindings.some((binding) => binding.group.owner_id !== p.id)
      )
        throw new AppError("storage_unavailable", 503, "来源名额状态不可用。");
      const observations = await this.accountObservations(
        bindings.map((binding) => binding.group),
      );
      const result = await this.readSummaryBatch(p, sources, observations);
      const summaries = new Map(
        (
          result.at(-1)!.results as (Record<string, unknown> & {
            source_id: string;
          })[]
        ).map(({ source_id, ...summary }) => [source_id, summary]),
      );
      return sourceUsageBatchResponseSchema.parse({
        observed_at: nowSeconds(),
        items: sources.map((source) => {
          const summary = summaries.get(source.id)!;
          const binding = bindings.find(
            (binding) => binding.source_id === source.id,
          );
          return {
            source_id: source.id,
            summary: {
              ...summary,
              distribution_paused: Boolean(summary.distribution_paused),
            },
            budget: usageBudget(
              binding ? observations.get(binding.group.id)! : null,
            ),
          };
        }),
      });
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "来源、版本或授权已改变，请刷新来源列表。",
        );
      throw error;
    }
  }
  async listDistribution(p: Principal, sourceId: string, cursor = "") {
    if (p.kind !== "session" && p.kind !== "key")
      throw new AppError("forbidden", 403, "无权查看使用记录。");
    if (p.kind === "key" && !p.policy?.sources.existing_ids.includes(sourceId))
      throw new AppError("not_found", 404, "来源不存在。");
    try {
      const source = await this.readUsageSource(p, sourceId);
      let observation: AccountObservation | null = null;
      if (source.kind !== "managed") {
        const group = await this.group(sourceId);
        if (!group || group.owner_id !== p.id)
          throw new AppError(
            "storage_unavailable",
            503,
            "来源名额状态不可用。",
          );
        observation = await this.accountObservation(group);
      }
      const results = await this.readUsagePage(
        p,
        sourceId,
        cursor,
        source,
        observation,
      );
      const rows = results.at(-2)!.results as (Record<string, unknown> & {
        member_id: string;
        authorization_json: string;
      })[];
      const { source_id: _sourceId, ...summary } = results.at(-1)!
        .results[0] as Record<string, unknown>;
      return sourceUsageResponseSchema.parse({
        observed_at: nowSeconds(),
        summary: {
          ...summary,
          distribution_paused: Boolean(summary.distribution_paused),
        },
        budget: usageBudget(observation),
        items: rows
          .slice(0, 50)
          .map(({ authorization_json, is_excluded, ...row }) => ({
            ...row,
            is_excluded: Boolean(is_excluded),
            authorization: JSON.parse(authorization_json),
          })),
        next_cursor: rows.length > 50 ? rows[49].member_id : null,
      });
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("not_found", 404, "来源不存在或访问已失效。");
      throw error;
    }
  }
}

function usageBudget(observation: AccountObservation | null) {
  if (!observation) return null;
  const effective = observation.effective_policy;
  return {
    ...effective,
    observed_at: observation.observed_at,
    active_ip_count: observation.active_ip_count,
    index_ready: observation.index_ready,
    capacity: !observation.index_ready
      ? "index_pending"
      : !effective.enabled
        ? "unlimited"
        : observation.active_ip_count >= effective.max_unique_ips
          ? "full"
          : "available",
    window_start: observation.observed_at - effective.window_seconds,
  };
}
