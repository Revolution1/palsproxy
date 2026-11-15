import { z } from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import { ManagedSourceLifecycleRepository } from "./managed-source-lifecycle.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";

export class NodeStateRepository extends CircleRepository {
  async set(
    p: Principal,
    machineId: string,
    nodeId: string,
    machineRevision: number,
    nodeRevision: number,
    paused: boolean,
  ) {
    if (
      !z.uuid().safeParse(machineId).success ||
      !z.uuid().safeParse(nodeId).success ||
      !Number.isSafeInteger(machineRevision) ||
      machineRevision < 1 ||
      machineRevision >= Number.MAX_SAFE_INTEGER
    )
      throw new AppError("invalid_input", 400, "节点状态输入无效。");
    const guard = crypto.randomUUID();
    const key =
      p.kind === "key"
        ? "AND EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='machines:write') AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.machines.existing_ids') WHERE value=m.id))"
        : "";
    await this.write(p, paused ? "node.paused" : "node.resumed", nodeId, [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM node_instances n JOIN machines m ON m.id=n.machine_id WHERE n.id=? AND n.machine_id=? AND n.archived_at IS NULL AND m.owner_id=? AND m.revision=? AND m.desired_revision<9007199254740991 AND (m.enrollment_state='paired' OR (?=1 AND m.enrollment_state='revoked')) AND (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=? ${key}) THEN 1 ELSE 0 END`,
        guard,
        nodeId,
        machineId,
        p.id,
        machineRevision,
        paused ? 1 : 0,
        nodeRevision,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      this.statement(
        "UPDATE node_instances SET paused=? WHERE id=?",
        paused ? 1 : 0,
        nodeId,
      ),
      this.statement(
        "UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=?",
        machineId,
      ),
      ...new ManagedSourceLifecycleRepository(this.db).changed(nodeId),
    ]);
    return { ok: true as const };
  }
}
