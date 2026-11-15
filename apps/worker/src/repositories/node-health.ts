import { compareDNS } from "../domain/node-dns-comparison.ts";
import { nodeDNSObservation, nodeDNSCheckSchema } from "@palsproxy/contracts";
import {
  agentPresenceSchema,
  machineHeartbeatSchema,
  nodeHealthEvidence,
  nodeHealthSchema,
  type Machine,
} from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
export class NodeHealthRepository extends CircleRepository {
  async read(
    p: Principal,
    machineId: string,
    nodeId: string,
    now = new Date(),
    tls?: { revision: number; required: boolean },
  ) {
    const results = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT m.enrollment_state,m.desired_revision,m.heartbeat,m.last_received_at,n.id AS node_id,n.protocol,n.paused,n.archived_at,(SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1) AS revision,s.payload,d.observation AS dns_observation,e.node_revision AS expected_revision,e.ipv4 AS expected_ipv4,e.ipv6 AS expected_ipv6 FROM machine_runtime m JOIN node_instances n ON n.machine_id=m.id LEFT JOIN machine_presence_runtime s ON s.machine_id=m.id LEFT JOIN node_dns_observations d ON d.node_id=n.id LEFT JOIN node_dns_expectations e ON e.node_id=n.id WHERE m.id=? AND n.id=? AND m.owner_id=? ${p.kind === "key" ? "AND EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='machines:read') AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.machines.existing_ids') WHERE value=m.id))" : ""}`,
        machineId,
        nodeId,
        p.id,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    return projectNodeHealth(
      machineId,
      nodeId,
      results.at(-1)!.results[0] as NodeHealthRow | undefined,
      now,
      tls,
    );
  }
}
export type NodeHealthRow = {
  enrollment_state: Machine["enrollment_state"];
  desired_revision: number;
  heartbeat: string | null;
  last_received_at: string | null;
  node_id: string;
  protocol: string;
  paused: number;
  archived_at: string | null;
  revision: number;
  payload: string | null;
  dns_observation: string | null;
  expected_revision: number | null;
  expected_ipv4: string | null;
  expected_ipv6: string | null;
};
export function projectNodeHealth(
  machineId: string,
  nodeId: string,
  row: NodeHealthRow | undefined,
  now: Date,
  tls?: { revision: number; required: boolean },
) {
  if (!row) throw new AppError("not_found", 404, "节点不存在或不可访问。");
  const machine = {
      ...row,
      heartbeat: row.heartbeat
        ? machineHeartbeatSchema.parse(JSON.parse(row.heartbeat))
        : null,
    },
    snapshot = row.payload
      ? agentPresenceSchema.parse(JSON.parse(row.payload))
      : null;
  const dns = nodeDNSObservation(
    machineId,
    nodeId,
    row.revision,
    row.dns_observation
      ? nodeDNSCheckSchema.parse(JSON.parse(row.dns_observation))
      : null,
    now.getTime(),
  );
  const health = nodeHealthSchema.parse({
    machine_id: machineId,
    node_id: nodeId,
    node_revision: row.revision,
    observed_at: now.toISOString(),
    ...nodeHealthEvidence(
      machine,
      {
        ...row,
        paused: !!row.paused,
        tls_required:
          row.protocol === "shadowsocks"
            ? false
            : tls?.revision === row.revision
              ? tls.required
              : undefined,
      },
      snapshot,
      now.getTime(),
      dns,
      compareDNS(
        {
          bound_revision: row.expected_revision,
          ipv4: JSON.parse(row.expected_ipv4 ?? "[]"),
          ipv6: JSON.parse(row.expected_ipv6 ?? "[]"),
        },
        dns,
      ),
    ),
  });
  return health;
}
