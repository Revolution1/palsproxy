import { certificateObservationSchema } from "./certificate-observation.ts";
import { z } from "zod";
import type { Machine } from "./machines.ts";
const version = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const node = z
  .object({
    node_id: z.uuid(),
    revision: version,
    certificate: certificateObservationSchema.optional(),
    members: z
      .array(
        z
          .object({
            member_id: z.uuid(),
            active_ips: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
          })
          .strict(),
      )
      .max(1000),
  })
  .strict()
  .refine(
    (n) => new Set(n.members.map((m) => m.member_id)).size === n.members.length,
  );
export const agentPresenceSchema = z
  .object({
    boot_id: z.uuid(),
    sequence: version,
    applied_revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    sampled_at: z.iso.datetime(),
    coverage: z.literal("core_excludes_loopback"),
    nodes: z.array(node).max(100),
  })
  .strict()
  .refine(
    (v) =>
      new Set(v.nodes.map((n) => n.node_id)).size === v.nodes.length &&
      v.nodes.every(
        (n) =>
          n.revision <= v.applied_revision &&
          (!n.certificate ||
            (Date.parse(n.certificate.not_before) <= Date.parse(v.sampled_at) &&
              Date.parse(n.certificate.not_after) >= Date.parse(v.sampled_at))),
      ),
  );
export type AgentPresence = z.infer<typeof agentPresenceSchema>;
/** Only 'current' permits displaying snapshot members as currently observed. */
export function presenceState(
  machine: Pick<
    Machine,
    "enrollment_state" | "heartbeat" | "desired_revision" | "last_received_at"
  >,
  snapshot: Pick<AgentPresence, "boot_id" | "sequence" | "applied_revision" | "sampled_at"> | null,
  now: number,
): "current" | "stale" | "unavailable" {
  const h = machine.heartbeat;
  if (
    !snapshot ||
    !h ||
    machine.enrollment_state !== "paired" ||
    h.core_state !== "running" ||
    h.boot_id !== snapshot.boot_id ||
    h.sequence < snapshot.sequence ||
    h.applied_revision !== snapshot.applied_revision ||
    machine.desired_revision !== snapshot.applied_revision
  )
    return "unavailable";
  const sample = Date.parse(snapshot.sampled_at),
    received = Date.parse(machine.last_received_at ?? "");
  if (
    !Number.isFinite(now) ||
    !Number.isFinite(sample) ||
    !Number.isFinite(received) ||
    sample > now ||
    received > now ||
    now - sample > 90000 ||
    now - received > 90000
  )
    return "stale";
  return "current";
}
