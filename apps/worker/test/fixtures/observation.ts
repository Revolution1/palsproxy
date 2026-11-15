import type { D1Database } from "@cloudflare/workers-types";
import {
  machineHeartbeatSchema,
  agentPresenceSchema,
} from "@palsproxy/contracts";
import { presenceSummary } from "../../src/domain/presence-summary.ts";
// Test fixtures use the same immutable journal and ordering constraints as runtime.
export async function seedHeartbeat(
  db: D1Database,
  machine: string,
  input: string | unknown,
  receivedAt: string,
  presenceInput?: unknown,
) {
  const presence = presenceInput
    ? agentPresenceSchema.parse(presenceInput)
    : undefined;
  const raw = typeof input === "string" ? JSON.parse(input) : input;
  const heartbeat = machineHeartbeatSchema.parse(
    Object.fromEntries(
      Object.keys(machineHeartbeatSchema.shape)
        .filter((k) => k in raw)
        .map((k) => [k, raw[k]]),
    ),
  );
  await db
    .prepare(
      "INSERT INTO machine_heartbeat_boots(machine_id,boot_id,generation) SELECT ?,?,COALESCE((SELECT MAX(generation) FROM machine_heartbeat_boots WHERE machine_id=?),0)+1 WHERE NOT EXISTS(SELECT 1 FROM machine_heartbeat_boots WHERE machine_id=? AND boot_id=?)",
    )
    .bind(machine, heartbeat.boot_id, machine, machine, heartbeat.boot_id)
    .run();
  await db
    .prepare(
      "INSERT INTO machine_heartbeat_journal(machine_id,received_at,generation,sequence,boot_id,payload,presence_payload,presence_summary) SELECT ?,?,generation,?,?,?,?,? FROM machine_heartbeat_boots WHERE machine_id=? AND boot_id=?",
    )
    .bind(
      machine,
      receivedAt,
      heartbeat.sequence,
      heartbeat.boot_id,
      JSON.stringify(heartbeat),
      presence ? JSON.stringify(presence) : null,
      presence ? JSON.stringify(presenceSummary(presence)) : null,
      machine,
      heartbeat.boot_id,
    )
    .run();
}
