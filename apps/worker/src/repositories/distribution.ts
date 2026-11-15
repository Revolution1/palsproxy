import { AppError } from "../services/errors.ts";
import { SourceRepository } from "./sources.ts";
import type { Principal } from "../services/principal.ts";
import type {
  DistributionPolicy,
  DistributionStatus,
} from "@palsproxy/contracts";
import { nowSeconds } from "../services/auth.ts";
import type { KeyScope } from "@palsproxy/contracts";
export type LimitGroup = DistributionPolicy & {
  id: string;
  owner_id: string;
  revision: number;
};
export type AccountObservation = {
  revision: number;
  groups: LimitGroup[];
  index_ready: boolean;
  effective_policy: DistributionPolicy;
  active_ip_count: number;
  observed_at: number;
};
export class DistributionRepository extends SourceRepository {
  scopeGuard(p: Principal, ids: string[], scope: KeyScope) {
    if (p.kind !== "key") return [];
    const guard = crypto.randomUUID();
    return [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM api_keys k WHERE k.id=? AND k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value=?) AND NOT EXISTS(SELECT 1 FROM json_each(?) target WHERE target.value NOT IN (SELECT value FROM json_each(k.resource_policy,'$.sources.existing_ids')))) THEN 1 ELSE 0 END`,
        guard,
        p.key_id!,
        p.hash,
        scope,
        JSON.stringify(ids),
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  // Resolve all bound IDs in the final transaction: a policy affects more than the URL's source.
  policyGuard(
    p: Principal,
    groups: LimitGroup[],
    scope: KeyScope = "sources:policy",
  ) {
    if (p.kind !== "key") return [];
    const guard = crypto.randomUUID();
    return [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM api_keys k WHERE k.id=? AND k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value=?) AND NOT EXISTS(SELECT 1 FROM source_limit_bindings b WHERE b.group_id IN (SELECT value FROM json_each(?)) AND b.source_id NOT IN (SELECT value FROM json_each(k.resource_policy,'$.sources.existing_ids')))) THEN 1 ELSE 0 END`,
        guard,
        p.key_id!,
        p.hash,
        scope,
        JSON.stringify(groups.map((g) => g.id)),
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  async assertPolicyAccess(p: Principal, group: LimitGroup) {
    try {
      await this.db.batch([
        ...this.principalGuard(p),
        ...this.groupGuard(group),
        ...this.policyGuard(p, [group], "sources:read"),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "来源或授权已改变，请重新读取。",
        );
      throw error;
    }
  }
  async group(sourceId: string): Promise<LimitGroup | null> {
    const row = await this.statement(
      "SELECT g.* FROM source_limit_groups g JOIN source_limit_bindings b ON b.group_id=g.id WHERE b.source_id=?",
      sourceId,
    ).first<Omit<LimitGroup, "enabled"> & { enabled: number }>();
    return row ? { ...row, enabled: !!row.enabled } : null;
  }
  async groupsForSources(ids: string[]) {
    const rows = (
      await this.statement(
        "SELECT b.source_id,g.* FROM source_limit_bindings b JOIN source_limit_groups g ON g.id=b.group_id WHERE b.source_id IN (SELECT value FROM json_each(?))",
        JSON.stringify(ids),
      ).all<
        Omit<LimitGroup, "enabled"> & { enabled: number; source_id: string }
      >()
    ).results;
    return rows.map(({ source_id, enabled, ...g }) => ({
      source_id,
      group: { ...g, enabled: !!enabled },
    }));
  }
  async status(
    group: LimitGroup,
    proposed?: DistributionPolicy,
  ): Promise<DistributionStatus> {
    const sources = (
      await this.statement(
        "SELECT s.id,s.name FROM sources s JOIN source_limit_bindings b ON b.source_id=s.id WHERE b.group_id=? ORDER BY s.id",
        group.id,
      ).all<{ id: string; name: string }>()
    ).results;
    const observation = await this.accountObservation(group, proposed);
    const { owner_id: _owner, ...safe } = group;
    return {
      ...safe,
      ...proposed,
      sources,
      index_ready: observation.index_ready,
      effective_policy: observation.effective_policy,
      active_ip_count: observation.active_ip_count,
    };
  }
  async accountObservation(
    group: LimitGroup,
    proposed?: DistributionPolicy,
  ): Promise<AccountObservation> {
    const observations = await this.accountObservations(
      [group],
      proposed ? { id: group.id, policy: proposed } : undefined,
    );
    return observations.get(group.id)!;
  }
  async accountObservations(
    roots: LimitGroup[],
    proposed?: { id: string; policy: DistributionPolicy },
  ) {
    const ids = [...new Set(roots.map((group) => group.id))];
    if (!ids.length) return new Map<string, AccountObservation>();
    const graph = await this.accountGraph(ids);
    const observed_at = nowSeconds();
    const observations = ids.map((id) => {
      const account = graph.accounts.get(id);
      if (!account?.length)
        throw new AppError(
          "revision_conflict",
          409,
          "账户关联已改变，请重新读取。",
        );
      const groups = account.map((group) =>
        group.id === proposed?.id ? { ...group, ...proposed.policy } : group,
      );
      return { id, groups, effective_policy: effectivePolicy(groups) };
    });
    const counts = await this.statement(
      "SELECT json_extract(request.value,'$.id') AS id,(SELECT COUNT(DISTINCT ip_key) FROM source_ip_issues WHERE group_id IN (SELECT value FROM json_each(request.value,'$.groups')) AND last_issued_at>json_extract(request.value,'$.since')) AS n FROM json_each(?) request",
      JSON.stringify(
        observations.map((observation) => ({
          id: observation.id,
          groups: observation.groups.map((group) => group.id),
          since: observed_at - observation.effective_policy.window_seconds,
        })),
      ),
    ).all<{ id: string; n: number }>();
    const byId = new Map(counts.results.map((row) => [row.id, row.n]));
    return new Map(
      observations.map((observation) => [
        observation.id,
        {
          revision: graph.revision,
          groups: observation.groups,
          index_ready: graph.ready,
          effective_policy: observation.effective_policy,
          active_ip_count: byId.get(observation.id)!,
          observed_at,
        },
      ]),
    );
  }
  // An informational observation can be pending; it must not require an index-ready gate.
  observationGuard(observation: AccountObservation) {
    const id = crypto.randomUUID();
    return [
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM source_distribution_state WHERE id=1 AND revision=?) THEN 1 ELSE 0 END",
        id,
        observation.revision,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", id),
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN NOT EXISTS(SELECT 1 FROM json_each(?) expected WHERE NOT EXISTS(SELECT 1 FROM source_limit_groups g WHERE g.id=json_extract(expected.value,'$.id') AND g.owner_id=json_extract(expected.value,'$.owner_id') AND g.revision=json_extract(expected.value,'$.revision'))) THEN 1 ELSE 0 END",
        id,
        JSON.stringify(
          observation.groups.map(({ id, owner_id, revision }) => ({
            id,
            owner_id,
            revision,
          })),
        ),
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", id),
    ];
  }
  async accountGraph(roots: string[]) {
    const results = await this.db.batch([
      this.statement(
        "SELECT revision,NOT EXISTS(SELECT 1 FROM sources s LEFT JOIN source_limit_index i ON i.source_id=s.id WHERE s.kind IN ('manual','subscription_url') AND (i.source_id IS NULL OR i.snapshot_id<>s.snapshot_id OR i.identity_version<>2)) AS ready FROM source_distribution_state WHERE id=1",
      ),
      this.statement(
        `WITH RECURSIVE reachable(root,id) AS (
          SELECT value,value FROM json_each(?)
          UNION
          SELECT r.root,b.group_id FROM reachable r JOIN source_limit_identities a ON a.group_id=r.id JOIN source_limit_identities b ON b.identity_key=a.identity_key
        ) SELECT r.root,g.* FROM reachable r JOIN source_limit_groups g ON g.id=r.id LIMIT 10001`,
        JSON.stringify([...new Set(roots)]),
      ),
    ]);
    const rows = results[1].results as (Omit<LimitGroup, "enabled"> & {
      root: string;
      enabled: number;
    })[];
    if (rows.length > 10000)
      throw new AppError(
        "storage_unavailable",
        503,
        "账户关联超过当前处理上限。",
      );
    const accounts = new Map<string, LimitGroup[]>();
    for (const { root, enabled, ...g } of rows)
      accounts.set(root, [
        ...(accounts.get(root) ?? []),
        { ...g, enabled: !!enabled },
      ]);
    for (const members of accounts.values()) {
      if (members.length > 200)
        throw new AppError(
          "storage_unavailable",
          503,
          "账户关联超过当前处理上限。",
        );
      members.sort((a, b) => a.id.localeCompare(b.id));
    }
    const revision = (results[0].results[0] as { revision: number } | undefined)
      ?.revision;
    if (!revision || roots.some((id) => !accounts.has(id)))
      throw new AppError("revision_conflict", 409, "账户关联已改变，请重试。");
    return {
      revision,
      accounts,
      ready: !!(results[0].results[0] as { ready: number }).ready,
    };
  }
  accountGuard(revision: number) {
    const id = crypto.randomUUID();
    return [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM source_distribution_state WHERE id=1 AND revision=?) AND NOT EXISTS(SELECT 1 FROM sources s LEFT JOIN source_limit_index i ON i.source_id=s.id WHERE s.kind IN ('manual','subscription_url') AND (i.source_id IS NULL OR i.snapshot_id<>s.snapshot_id OR i.identity_version<>2)) THEN 1 ELSE 0 END`,
        id,
        revision,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", id),
    ];
  }

  groupGuard(g: LimitGroup) {
    const id = crypto.randomUUID();
    return [
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM source_limit_groups WHERE id=? AND owner_id=? AND revision=?) THEN 1 ELSE 0 END",
        id,
        g.id,
        g.owner_id,
        g.revision,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", id),
    ];
  }
  set(p: Principal, g: LimitGroup, input: DistributionPolicy) {
    return this.write(p, "source.distribution_updated", g.id, [
      ...this.policyGuard(p, [g]),
      ...this.groupGuard(g),
      this.statement(
        "UPDATE source_limit_groups SET enabled=?,max_unique_ips=?,window_seconds=?,revision=revision+1 WHERE id=?",
        input.enabled ? 1 : 0,
        input.max_unique_ips,
        input.window_seconds,
        g.id,
      ),
    ]);
  }
  // Merge retains the union of all issued IPs; it never releases history or weakens enabled limits.
  merge(p: Principal, from: LimitGroup, to: LimitGroup) {
    const enabled = from.enabled || to.enabled;
    const max =
      from.enabled && to.enabled
        ? Math.min(from.max_unique_ips, to.max_unique_ips)
        : from.enabled
          ? from.max_unique_ips
          : to.max_unique_ips;
    const window = Math.max(from.window_seconds, to.window_seconds);
    return this.write(p, "source.distribution_merged", to.id, [
      ...this.policyGuard(p, [from, to]),
      ...this.groupGuard(from),
      ...this.groupGuard(to),
      this.statement(
        "INSERT INTO source_ip_issues(group_id,ip_key,last_issued_at) SELECT ?,ip_key,last_issued_at FROM source_ip_issues WHERE group_id=? ON CONFLICT(group_id,ip_key) DO UPDATE SET last_issued_at=MAX(last_issued_at,excluded.last_issued_at)",
        to.id,
        from.id,
      ),
      this.statement(
        "UPDATE source_limit_bindings SET group_id=? WHERE group_id=?",
        to.id,
        from.id,
      ),
      this.statement(
        "UPDATE source_limit_groups SET enabled=?,max_unique_ips=?,window_seconds=?,revision=revision+1 WHERE id=?",
        enabled ? 1 : 0,
        max,
        window,
        to.id,
      ),
      this.statement(
        "UPDATE source_limit_identities SET group_id=? WHERE group_id=?",
        to.id,
        from.id,
      ),
      this.statement("DELETE FROM source_ip_issues WHERE group_id=?", from.id),
      this.statement("DELETE FROM source_limit_groups WHERE id=?", from.id),
      this.statement(
        "UPDATE source_distribution_state SET revision=revision+1 WHERE id=1",
      ),
    ]);
  }
}

export function effectivePolicy(groups: LimitGroup[]): DistributionPolicy {
  const enabled = groups.filter((g) => g.enabled);
  return {
    enabled: enabled.length > 0,
    max_unique_ips: Math.min(
      ...(enabled.length ? enabled : groups).map((g) => g.max_unique_ips),
    ),
    window_seconds: Math.max(...groups.map((g) => g.window_seconds)),
  };
}
