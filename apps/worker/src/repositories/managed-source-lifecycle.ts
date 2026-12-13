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
