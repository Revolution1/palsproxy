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
    sharing_groups: { id: string }[];
  }[];
};

export class GroupChangeRepository extends CircleRepository {
  private snapshotQuery(p: Principal, id: string) {
    const access = sourceReadAccess(p);
    // This state is internal. Public output contains visible metadata and aggregate effects only.
    const sql = `SELECT json_object(
      'group',json_object('id',g.id,'name',g.name,'revision',g.revision,'status',g.status),
      'members',json((SELECT json_group_array(json_object('id',id,'display_name',display_name,'status',status)) FROM (SELECT id,display_name,status FROM members ORDER BY id))),
      'groups',json((SELECT json_group_array(json_object('id',id,'status',status,'members',json((SELECT json_group_array(member_id) FROM (SELECT member_id FROM member_group_members WHERE group_id=mg.id ORDER BY member_id))))) FROM (SELECT id,status FROM member_groups WHERE created_by=? ORDER BY id) mg)),
      'sources',json((SELECT json_group_array(json_object('id',s.id,'name',s.name,'owner_id',s.owner_id,'status',s.status,'excluded',json(json_extract(s.sharing,'$.excluded_member_ids')),'sharing_groups',json(json_extract(s.sharing,'$.groups')))) FROM (SELECT s.* FROM sources s JOIN members m ON m.id=s.owner_id WHERE s.owner_id=? AND s.visibility='groups' AND EXISTS(SELECT 1 FROM json_each(s.sharing,'$.groups') WHERE json_extract(value,'$.id')=?) AND ${access.sql} ORDER BY s.id) s))
    ) AS state FROM member_groups g WHERE g.id=? AND g.created_by=?`;
    return {
      sql,
      args: [p.id, p.id, id, ...access.args, id, p.id],
    };
  }

  async snapshot(p: Principal, id: string) {
    const query = this.snapshotQuery(p, id);
    try {
      const result = await this.db.batch([
        ...this.principalGuard(p),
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
