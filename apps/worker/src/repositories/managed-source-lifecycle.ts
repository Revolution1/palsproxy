import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";

/** Internal statements: the caller must include these in an authorized node write. */
export class ManagedSourceLifecycleRepository extends CircleRepository {
  bind(machineId: string, nodeId: string, actor?: Principal) {
    const statements = [
      this.statement(
        `INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,snapshot_id,created_at)
        SELECT m.id,m.owner_id,m.name,'managed','private','{"visibility":"private","groups":[],"excluded_member_ids":[]}','{"monthly_cost":null,"currency":"CNY","monthly_traffic_gb":null,"notes":""}',m.id,m.created_at
        FROM machines m WHERE m.id=? AND NOT EXISTS(SELECT 1 FROM machine_managed_sources WHERE machine_id=m.id)`,
        machineId,
      ),
    ];
    // Only the INSERT immediately above can authorize a newly created source.
    // Existing machine sources never gain access from adding another node.
    if (
      actor?.kind === "key" &&
      actor.scopes?.includes("sources:write") &&
      actor.policy?.sources.allow_create
    ) {
      const guard = crypto.randomUUID();
      statements.push(
        this.statement(
          "UPDATE api_keys SET resource_policy=json_insert(resource_policy,'$.sources.existing_ids[#]',?) WHERE changes()=1 AND token_hash=? AND member_id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM json_each(scopes) WHERE value='sources:write') AND json_extract(resource_policy,'$.sources.allow_create')=1 AND json_array_length(resource_policy,'$.sources.existing_ids')<100",
          machineId,
          actor.hash,
          actor.id,
        ),
        this.statement(
          "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machine_managed_sources WHERE machine_id=?) OR EXISTS(SELECT 1 FROM api_keys WHERE token_hash=? AND EXISTS(SELECT 1 FROM json_each(resource_policy,'$.sources.existing_ids') WHERE value=?)) THEN 1 ELSE 0 END",
          guard,
          machineId,
          actor.hash,
          machineId,
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      );
    }
    statements.push(
      this.statement(
        `INSERT INTO machine_managed_sources(machine_id,source_id) SELECT m.id,s.id FROM machines m JOIN sources s ON s.id=m.id AND s.kind='managed' AND s.owner_id=m.owner_id
        WHERE m.id=? AND NOT EXISTS(SELECT 1 FROM machine_managed_sources WHERE machine_id=m.id)`,
        machineId,
      ),
      this.statement(
        "INSERT INTO source_managed_nodes(source_id,node_id) SELECT source_id,? FROM machine_managed_sources WHERE machine_id=?",
        nodeId,
        machineId,
      ),
    );
    return statements;
  }
  changed(nodeId: string, archive = false) {
    const statements = [
      this.statement(
        "UPDATE sources SET revision=revision+1 WHERE id IN (SELECT source_id FROM source_managed_nodes WHERE node_id=?)",
        nodeId,
      ),
    ];
    if (archive)
      statements.push(
        this.statement(
          "DELETE FROM source_managed_nodes WHERE node_id=?",
          nodeId,
        ),
      );
    return statements;
  }
}
