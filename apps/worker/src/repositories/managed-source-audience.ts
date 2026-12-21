import { z } from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import { AppError } from "../services/errors.ts";

// Desired node identities are the union of active source audiences. Never use
// this internal query as a public member directory or as authorization to write.
const audienceSql = `SELECT u.id FROM members u WHERE u.status='active' AND EXISTS(
 SELECT 1 FROM source_managed_nodes b JOIN sources s ON s.id=b.source_id
 JOIN members owner ON owner.id=s.owner_id JOIN node_instances n ON n.id=b.node_id
 JOIN machines m ON m.id=n.machine_id
 WHERE n.id=? AND n.archived_at IS NULL AND m.enrollment_state='paired'
 AND s.kind='managed' AND s.status='active' AND s.distribution_paused=0 AND s.deleted_at IS NULL AND owner.status='active' AND m.owner_id=s.owner_id
 AND (u.id=s.owner_id OR (u.id NOT IN (SELECT value FROM json_each(s.sharing,'$.excluded_member_ids'))
 AND (s.visibility='circle' OR (s.visibility='groups' AND EXISTS(
 SELECT 1 FROM json_each(s.sharing,'$.groups') sg JOIN member_groups g ON g.created_by=s.owner_id AND g.id=json_extract(sg.value,'$.id')
 JOIN member_group_members gm ON gm.group_id=g.id
 WHERE gm.member_id=u.id AND g.status='active'
 )))))
) ORDER BY u.id`;

export class ManagedSourceAudienceRepository extends CircleRepository {
  private node(nodeId: string) {
    if (!z.uuid().safeParse(nodeId).success)
      throw new AppError("invalid_input", 400, "节点 ID 无效。");
  }
  async desiredForNodes(ids: string[]) {
    if (!ids.length) return [];
    const rows = await this.db.batch<{ id: string }>(ids.map(id => {
      this.node(id);
      return this.statement(audienceSql + " LIMIT 1001", id);
    }));
    return rows.map(({ results }) => {
      if (results.length > 1000)
        throw new AppError("node_member_limit", 409, "节点使用成员超过限制。");
      return results.map(row => row.id);
    });
  }
  async desiredMembers(nodeId: string) {
    return (await this.desiredForNodes([nodeId]))[0];
  }
  /** Include in the authorized config publication batch after any sharing edits.
   * Recomputing the union catches membership, exclusions and alternate-source
   * changes even when the edited source revision itself did not change. */
  private validateExpected(nodeId: string, expected: string[]) {
    this.node(nodeId);
    const parsed = z.array(z.uuid()).max(1000).safeParse(expected);
    if (!parsed.success || new Set(expected).size !== expected.length)
      throw new AppError("invalid_input", 400, "节点使用成员无效。");
  }
  audienceAssertion(nodeId: string, expected: string[]) {
    this.validateExpected(nodeId, expected);
    return this.statement(
      `SELECT CASE WHEN (SELECT json_group_array(id) FROM (${audienceSql}))=? THEN 1 ELSE 0 END AS ok`,
      nodeId,
      JSON.stringify([...expected].sort()),
    );
  }
  audienceGuard(nodeId: string, expected: string[]) {
    this.validateExpected(nodeId, expected);
    const id = crypto.randomUUID();
    return [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN (SELECT json_group_array(id) FROM (${audienceSql}))=? THEN 1 ELSE 0 END`,
        id,
        nodeId,
        JSON.stringify([...expected].sort()),
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", id),
    ];
  }
}
