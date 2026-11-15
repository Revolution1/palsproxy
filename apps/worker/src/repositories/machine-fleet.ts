import {
  machineFleetSchema,
  machineConnectionState,
  presenceState,
  type Machine,
  type AgentPresence,
} from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
export type FleetRow = Pick<
  Machine,
  "enrollment_state" | "desired_revision" | "last_received_at"
> & {
  heartbeat: string | null;
  observation: string;
  online_members: string;
  current_nodes: number;
  paused_nodes: number;
  archived_nodes: number;
};
import { limbSum, batchDeltaJSON } from "./machine-usage.ts";
/** One authorized snapshot across the directory; no UI cursor or per-server requests. */
export class MachineFleetRepository extends CircleRepository {
  async read(p: Principal, now = new Date()) {
    if (p.kind === "key" && !p.scopes?.includes("machines:read"))
      throw new AppError("forbidden", 403, "服务器读取权限不足。");
    const observed = now.toISOString(),
      month = observed.slice(0, 7) + "-01T00:00:00.000Z";
    const authorized = `WITH authorized AS (SELECT m.* FROM machine_runtime m WHERE m.owner_id=? ${p.kind === "key" ? "AND EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='machines:read') AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.machines.existing_ids') WHERE value=m.id))" : ""})`;
    const args = p.kind === "key" ? [p.id, p.hash] : [p.id];
    const results = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `${authorized} SELECT m.enrollment_state,m.desired_revision,m.last_received_at,m.heartbeat,
    json_object('boot_id',json_extract(s.payload,'$.boot_id'),'sequence',json_extract(s.payload,'$.sequence'),'applied_revision',json_extract(s.payload,'$.applied_revision'),'sampled_at',json_extract(s.payload,'$.sampled_at')) AS observation,
    (SELECT json_group_array(DISTINCT u.id) FROM json_each(s.payload,'$.nodes') v,json_each(v.value,'$.members') j JOIN node_instances n ON n.id=json_extract(v.value,'$.node_id') AND n.machine_id=m.id AND n.archived_at IS NULL AND n.paused=0 AND (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=json_extract(v.value,'$.revision') JOIN members u ON u.id=json_extract(j.value,'$.member_id') AND u.status='active' WHERE json_extract(j.value,'$.active_ips')>0 AND EXISTS(SELECT 1 FROM node_version_members g WHERE g.node_id=n.id AND g.member_id=u.id AND g.revision=json_extract(v.value,'$.revision'))) AS online_members,
    (SELECT COUNT(*) FROM node_instances WHERE machine_id=m.id AND archived_at IS NULL) AS current_nodes,
    (SELECT COUNT(*) FROM node_instances WHERE machine_id=m.id AND archived_at IS NULL AND paused=1) AS paused_nodes,
    (SELECT COUNT(*) FROM node_instances WHERE machine_id=m.id AND archived_at IS NOT NULL) AS archived_nodes
    FROM authorized m LEFT JOIN machine_presence_runtime s ON s.machine_id=m.id`,
        ...args,
      ),
      this.statement(
        `${authorized} SELECT (SELECT COUNT(*) FROM node_usage_batches b JOIN authorized a ON a.id=b.machine_id WHERE b.received_at>=? AND b.received_at<=?) AS batch_count,${limbSum("upload_bytes", "json_extract(j.value,'$.upload_bytes')")},${limbSum("download_bytes", "json_extract(j.value,'$.download_bytes')")} FROM authorized a CROSS JOIN node_usage_batches b INDEXED BY node_usage_received ON b.machine_id=a.id CROSS JOIN json_each(${batchDeltaJSON}) j WHERE b.received_at>=? AND b.received_at<=?`,
        ...args,
        month,
        observed,
        month,
        observed,
      ),
    ]);
    const row = results.at(-1)!.results[0] as Record<
      string,
      string | number | null
    >;
    const sum = (name: string) =>
      BigInt(row[name + "_high"] ?? 0) * 4294967296n +
      BigInt(row[name + "_low"] ?? 0);
    const upload = sum("upload_bytes"),
      download = sum("download_bytes");
    return projectMachineFleet(
      results.at(-2)!.results as FleetRow[],
      upload,
      download,
      Number(row.batch_count),
      now,
    );
  }
}
export function projectMachineFleet(
  rows: FleetRow[],
  upload: bigint,
  download: bigint,
  batchCount: number,
  now: Date,
) {
  const observed = now.toISOString(),
    month = observed.slice(0, 7) + "-01T00:00:00.000Z";
  const servers = {
      total: 0,
      pending: 0,
      connected: 0,
      stale: 0,
      unknown: 0,
      revoked: 0,
    },
    nodes = { current: 0, paused: 0, archived: 0 },
    members = new Set<string>();
  let current = 0,
    expires = now.getTime() + 90000;
  for (const raw of rows) {
    const machine = {
      ...raw,
      heartbeat: raw.heartbeat ? JSON.parse(raw.heartbeat) : null,
    };
    servers.total++;
    const connection = machineConnectionState(machine, now.getTime());
    servers[connection]++;
    if (connection === "connected")
      expires = Math.min(
        expires,
        Date.parse(machine.last_received_at!) + 90000,
      );
    nodes.current += raw.current_nodes;
    nodes.paused += raw.paused_nodes;
    nodes.archived += raw.archived_nodes;
    const observation = JSON.parse(raw.observation) as Pick<
      AgentPresence,
      "boot_id" | "sequence" | "applied_revision" | "sampled_at"
    >;
    if (
      presenceState(
        machine,
        observation.boot_id ? observation : null,
        now.getTime(),
      ) === "current"
    ) {
      current++;
      expires = Math.min(expires, Date.parse(observation.sampled_at) + 90000);
      for (const id of JSON.parse(raw.online_members)) members.add(id);
    }
  }
  return machineFleetSchema.parse({
    observed_at: observed,
    valid_until: new Date(expires).toISOString(),
    scope: "authorized_owned_servers",
    servers,
    nodes,
    presence: {
      known_members: members.size,
      current_servers: current,
      unknown_servers: servers.total - current,
      coverage: "core_excludes_loopback",
    },
    usage: {
      basis: "received_deduplicated_deltas",
      timezone: "UTC",
      month: {
        from: month,
        upload_bytes: upload.toString(),
        download_bytes: download.toString(),
        total_bytes: (upload + download).toString(),
        batch_count: batchCount,
      },
    },
  });
}
