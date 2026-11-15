import type { SourceActor, SourceReadActor } from "../services/source-actor.ts";
import { sourceActorKey } from "../services/source-actor.ts";
import { SourceRefreshScheduleRepository } from "./source-refresh-schedules.ts";
import { nowSeconds } from "../services/auth.ts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
export type IdentityPlan = {
  target: string;
  keys: string[];
  mappings: { identity_key: string; group_id: string }[];
  groups: { id: string; revision: number }[];
};
export class SourceIdentityRepository extends CircleRepository {
  override principalGuard(p: SourceReadActor) {
    return p.kind === "source_refresh"
      ? new SourceRefreshScheduleRepository(this.db).authorityGuard(
          p.authority,
          nowSeconds(),
        )
      : super.principalGuard(p);
  }
  async plan(
    p: SourceActor,
    sourceId: string,
    keys: string[],
  ): Promise<IdentityPlan> {
    const current = await this.statement(
      "SELECT group_id FROM source_limit_bindings WHERE source_id=?",
      sourceId,
    ).first<{ group_id: string }>();
    const mappings = (
      await this.statement(
        "SELECT identity_key,group_id FROM source_limit_identities WHERE owner_id=? AND identity_key IN (SELECT value FROM json_each(?)) ORDER BY identity_key",
        p.id,
        JSON.stringify(keys),
      ).all<{ identity_key: string; group_id: string }>()
    ).results;
    const groups = (
      await this.statement(
        `SELECT DISTINCT g.id,g.revision FROM source_limit_groups g WHERE g.owner_id=? AND (g.id IN (SELECT group_id FROM source_limit_bindings WHERE source_id=?) OR g.id IN (SELECT value FROM json_each(?))) ORDER BY g.id`,
        p.id,
        sourceId,
        JSON.stringify(mappings.map((m) => m.group_id)),
      ).all<{ id: string; revision: number }>()
    ).results;
    const key = sourceActorKey(p);
    if (key && mappings.length) {
      const affected = (
        await this.statement(
          "SELECT source_id FROM source_limit_bindings WHERE group_id IN (SELECT value FROM json_each(?))",
          JSON.stringify(groups.map((g) => g.id)),
        ).all<{ source_id: string }>()
      ).results;
      if (
        affected.some(
          (s) => !key.policy!.sources.existing_ids.includes(s.source_id),
        )
      )
        throw new AppError("forbidden", 403, "密钥没有关联来源权限。");
      if (
        mappings.some((m) => m.group_id !== current?.group_id) &&
        !key.scopes!.includes("sources:policy")
      )
        throw new AppError("forbidden", 403, "关联重复来源需要名额策略权限。");
    }
    return { target: current?.group_id ?? sourceId, keys, mappings, groups };
  }
  identityStatements(
    p: Pick<Principal, "id">,
    sourceId: string,
    snapshotId: string,
    plan: IdentityPlan,
  ) {
    const guard = crypto.randomUUID();
    const statements = [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN (SELECT json_group_array(json_object('identity_key',identity_key,'group_id',group_id)) FROM (SELECT identity_key,group_id FROM source_limit_identities WHERE owner_id=? AND identity_key IN (SELECT value FROM json_each(?)) ORDER BY identity_key))=? THEN 1 ELSE 0 END`,
        guard,
        p.id,
        JSON.stringify(plan.keys),
        JSON.stringify(plan.mappings),
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
    for (const g of plan.groups) {
      const id = crypto.randomUUID();
      statements.push(
        this.statement(
          "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM source_limit_groups WHERE id=? AND owner_id=? AND revision=?) THEN 1 ELSE 0 END",
          id,
          g.id,
          p.id,
          g.revision,
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", id),
      );
    }
    // Resolve the target through the source binding inside this transaction.
    const target =
      "(SELECT group_id FROM source_limit_bindings WHERE source_id=?)";
    for (const g of plan.groups) {
      if (g.id === plan.target) continue;
      statements.push(
        this.statement(
          `INSERT INTO source_ip_issues(group_id,ip_key,last_issued_at) SELECT ${target},ip_key,last_issued_at FROM source_ip_issues WHERE group_id=? AND group_id<>${target} ON CONFLICT(group_id,ip_key) DO UPDATE SET last_issued_at=MAX(last_issued_at,excluded.last_issued_at)`,
          sourceId,
          g.id,
          sourceId,
        ),
        this.statement(
          `UPDATE source_limit_groups SET max_unique_ips=CASE WHEN enabled=1 AND (SELECT enabled FROM source_limit_groups WHERE id=?)=1 THEN MIN(max_unique_ips,(SELECT max_unique_ips FROM source_limit_groups WHERE id=?)) WHEN (SELECT enabled FROM source_limit_groups WHERE id=?)=1 THEN (SELECT max_unique_ips FROM source_limit_groups WHERE id=?) ELSE max_unique_ips END,enabled=MAX(enabled,(SELECT enabled FROM source_limit_groups WHERE id=?)),window_seconds=MAX(window_seconds,(SELECT window_seconds FROM source_limit_groups WHERE id=?)),revision=revision+1 WHERE id=${target} AND id<>?`,
          g.id,
          g.id,
          g.id,
          g.id,
          g.id,
          g.id,
          sourceId,
          g.id,
        ),
        this.statement(
          `UPDATE source_limit_identities SET group_id=${target} WHERE group_id=? AND group_id<>${target}`,
          sourceId,
          g.id,
          sourceId,
        ),
        // Delete old issue rows before moving bindings; after that g may be the target.
        this.statement(
          `DELETE FROM source_ip_issues WHERE group_id=? AND group_id<>${target}`,
          g.id,
          sourceId,
        ),
        this.statement(
          `UPDATE source_limit_bindings SET group_id=${target} WHERE group_id=? AND group_id<>${target}`,
          sourceId,
          g.id,
          sourceId,
        ),
        this.statement(
          `DELETE FROM source_limit_groups WHERE id=? AND id<>${target}`,
          g.id,
          sourceId,
        ),
      );
    }
    statements.push(
      this.statement(
        `INSERT INTO source_limit_identities(owner_id,identity_key,group_id) SELECT ?,value,${target} FROM json_each(?) WHERE 1 ON CONFLICT(owner_id,identity_key) DO NOTHING`,
        p.id,
        sourceId,
        JSON.stringify(plan.keys),
      ),
      this.statement(
        "INSERT INTO source_limit_index(source_id,snapshot_id,identity_version) VALUES(?,?,2) ON CONFLICT(source_id) DO UPDATE SET snapshot_id=excluded.snapshot_id,identity_version=2",
        sourceId,
        snapshotId,
      ),
    );
    statements.push(
      this.statement(
        "UPDATE source_distribution_state SET revision=revision+1 WHERE id=1",
      ),
    );
    return statements;
  }
}
