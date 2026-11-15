import { CircleRepository } from "./circle.ts";
import { sourceReadAccess } from "./source-access.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";

export type GroupChangeState = {
  group: { id: string; name: string; revision: number; status: string };
  members: { id: string; display_name: string; status: string }[];
  groups: { id: string; status: string; members: string[] }[];
  sources: {
    id: string;
    name: string;
    owner_id: string;
    status: string;
    excluded: string[];
    grants: { group_id: string; member_id: string }[];
  }[];
};

export class GroupChangeRepository extends CircleRepository {
  private snapshotQuery(p: Principal, id: string) {
    const access = sourceReadAccess(p);
    // This state is internal. Public output contains visible metadata and aggregate effects only.
    const sourceFilter =
      p.kind === "key"
        ? "AND EXISTS(SELECT 1 FROM api_keys k WHERE k.id=? AND 'sources:read' IN (SELECT value FROM json_each(k.scopes)) AND s.id IN (SELECT value FROM json_each(k.resource_policy,'$.sources.existing_ids')))"
        : "";
    const sql = `SELECT json_object(
      'group',json_object('id',g.id,'name',g.name,'revision',g.revision,'status',g.status),
      'members',json((SELECT json_group_array(json_object('id',id,'display_name',display_name,'status',status)) FROM (SELECT id,display_name,status FROM members ORDER BY id))),
      'groups',json((SELECT json_group_array(json_object('id',id,'status',status,'members',json((SELECT json_group_array(member_id) FROM (SELECT member_id FROM member_group_members WHERE group_id=mg.id ORDER BY member_id))))) FROM (SELECT id,status FROM member_groups ORDER BY id) mg)),
      'sources',json((SELECT json_group_array(json_object('id',s.id,'name',s.name,'owner_id',s.owner_id,'status',s.status,'excluded',json(json_extract(s.sharing,'$.excluded_member_ids')),'grants',json((SELECT json_group_array(json_object('group_id',group_id,'member_id',member_id)) FROM (SELECT group_id,member_id FROM source_group_grants WHERE source_id=s.id ORDER BY group_id,member_id))))) FROM (SELECT s.* FROM sources s JOIN members m ON m.id=s.owner_id WHERE s.visibility='groups' AND EXISTS(SELECT 1 FROM json_each(s.sharing,'$.groups') WHERE json_extract(value,'$.id')=?) AND ${access.sql} ${sourceFilter} ORDER BY s.id) s)),
      'key_policy',${p.kind === "key" ? "(SELECT scopes||resource_policy FROM api_keys WHERE id=?)" : "NULL"}
    ) AS state FROM member_groups g WHERE g.id=?`;
    return {
      sql,
      args: [
        id,
        ...access.args,
        ...(p.kind === "key" ? [p.key_id!, p.key_id!] : []),
        id,
      ],
    };
  }
  private authority(p: Principal, id: string) {
    if (p.kind !== "key") return [];
    const guardId = crypto.randomUUID();
    return [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM api_keys k WHERE k.id=? AND 'groups:manage' IN (SELECT value FROM json_each(k.scopes)) AND 'members:read' IN (SELECT value FROM json_each(k.scopes)) AND ? IN (SELECT value FROM json_each(k.resource_policy,'$.groups.existing_ids'))) THEN 1 ELSE 0 END`,
        guardId,
        p.key_id!,
        id,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guardId),
    ];
  }
  async snapshot(p: Principal, id: string) {
    const query = this.snapshotQuery(p, id);
    try {
      const result = await this.db.batch([
        ...this.principalGuard(p),
        ...this.authority(p, id),
        this.statement(query.sql, ...query.args),
      ]);
      const row = result.at(-1)!.results[0] as { state: string } | undefined;
      if (!row) throw new AppError("not_found", 404, "分组不存在。");
      return row.state;
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("revision_conflict", 409, "分组或授权已改变。");
      throw error;
    }
  }
  unchanged(p: Principal, id: string, snapshot: string) {
    const query = this.snapshotQuery(p, id),
      guardId = crypto.randomUUID();
    return [
      ...this.authority(p, id),
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN (${query.sql})=? THEN 1 ELSE 0 END`,
        guardId,
        ...query.args,
        snapshot,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guardId),
    ];
  }
}
