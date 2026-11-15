import { DistributionRepository, type LimitGroup } from "./distribution.ts";
import type { Principal } from "../services/principal.ts";
import type { SourceSharingProposal } from "@palsproxy/contracts";
import { AppError } from "../services/errors.ts";

// Internal only. No member email, subscription ID, credential or IP enters the fingerprint.
const state = `json_object(
 'members',json((SELECT json_group_array(json_object('id',id,'display_name',display_name,'status',status)) FROM (SELECT id,display_name,status FROM members ORDER BY id))),
 'groups',json((SELECT json_group_array(json_object('id',g.id,'revision',g.revision,'status',g.status,'members',json((SELECT json_group_array(member_id) FROM (SELECT member_id FROM member_group_members WHERE group_id=g.id ORDER BY member_id))))) FROM (SELECT * FROM member_groups WHERE id IN (SELECT json_extract(value,'$.id') FROM json_each(?,'$.groups') UNION SELECT json_extract(value,'$.id') FROM json_each(s.sharing,'$.groups')) ORDER BY id) g)),
 'grants',json((SELECT json_group_array(json_object('group_id',group_id,'member_id',member_id)) FROM (SELECT group_id,member_id FROM source_group_grants WHERE source_id=s.id ORDER BY group_id,member_id))))`;
export type SharingState = {
  members: { id: string; display_name: string; status: string }[];
  groups: { id: string; revision: number; status: string; members: string[] }[];
  grants: { group_id: string; member_id: string }[];
};
export type SharingSnapshot = {
  id: string;
  revision: number;
  kind: string;
  status: string;
  distribution_paused: number;
  sharing: string;
  audience_state: string;
};
export class SourceSharingRepository extends DistributionRepository {
  async assertPolicyPreview(p: Principal, id: string, group: LimitGroup) {
    try {
      await this.db.batch([
        ...this.principalGuard(p),
        ...this.scopeGuard(p, [id], "sources:share"),
        ...this.policyGuard(p, [group]),
        ...this.groupGuard(group),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "来源或策略授权已改变，请重新读取。",
        );
      throw error;
    }
  }
  async inspect(p: Principal, id: string, input: SourceSharingProposal) {
    try {
      const result = await this.db.batch([
        ...this.principalGuard(p),
        ...this.scopeGuard(p, [id], "sources:share"),
        this.statement(
          `SELECT s.id,s.revision,s.kind,s.status,s.distribution_paused,s.sharing,${state} AS audience_state FROM sources s WHERE s.id=? AND s.owner_id=? AND s.deleted_at IS NULL`,
          JSON.stringify(input.sharing),
          id,
          p.id,
        ),
      ]);
      const snapshot = result.at(-1)!.results[0] as SharingSnapshot | undefined;
      if (!snapshot) throw new AppError("not_found", 404, "来源不存在。");
      return snapshot;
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
  async save(
    p: Principal,
    snapshot: SharingSnapshot,
    input: SourceSharingProposal,
    group: LimitGroup | null,
    accountGroups: LimitGroup[],
    accountRevision: number | null,
  ) {
    const guard = crypto.randomUUID();
    await this.write(p, "source.sharing_updated", snapshot.id, [
      ...this.scopeGuard(p, [snapshot.id], "sources:share"),
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM sources s WHERE s.id=? AND s.owner_id=? AND s.revision=? AND s.deleted_at IS NULL AND ${state}=?) THEN 1 ELSE 0 END`,
        guard,
        snapshot.id,
        p.id,
        snapshot.revision,
        JSON.stringify(input.sharing),
        snapshot.audience_state,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      ...(input.distribution && group
        ? [
            this.statement(
              "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM source_distribution_state WHERE id=1 AND revision=?) THEN 1 ELSE 0 END",
              guard,
              accountRevision,
            ),
            this.statement(
              "DELETE FROM auth_transaction_guards WHERE id=?",
              guard,
            ),
            ...accountGroups.flatMap((g) => this.groupGuard(g)),
            ...this.policyGuard(p, [group]),
            this.statement(
              "UPDATE source_limit_groups SET enabled=?,max_unique_ips=?,window_seconds=?,revision=revision+1 WHERE id=? AND revision=?",
              Number(input.distribution.policy.enabled),
              input.distribution.policy.max_unique_ips,
              input.distribution.policy.window_seconds,
              group.id,
              input.distribution.revision,
            ),
            ...this.guard(),
          ]
        : []),
      this.statement(
        "UPDATE sources SET visibility=?,sharing=?,revision=revision+1 WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL",
        input.sharing.visibility,
        JSON.stringify(input.sharing),
        snapshot.id,
        p.id,
        snapshot.revision,
      ),
      ...this.guard(),
      ...this.sharingStatements(snapshot.id, input.sharing),
      this.statement(
        "UPDATE node_instances SET sharing_managed=1 WHERE id IN (SELECT node_id FROM source_managed_nodes WHERE source_id=?)",
        snapshot.id,
      ),
    ]);
  }
}
