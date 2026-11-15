import { nodeDNSObservationSchema, dnsComparisonSchema } from "./node-dns.ts";
import { z } from "zod";
import { machineConnectionState, type Machine } from "./machines.ts";
import { presenceState, type AgentPresence } from "./agent-presence.ts";
const layers = [
  "control",
  "configuration",
  "core",
  "dns",
  "certificate",
  "listener",
  "handshake",
  "egress",
] as const;
export const nodeHealthSchema = z
  .object({
    machine_id: z.uuid(),
    node_id: z.uuid(),
    node_revision: z.number().int().positive(),
    observed_at: z.iso.datetime(),
    valid_until: z.iso.datetime(),
    mode: z.enum(["active", "paused", "archived"]),
    overall: z.enum([
      "partial",
      "attention",
      "unknown",
      "maintenance",
      "archived",
    ]),
    layers: z
      .array(
        z
          .object({
            layer: z.enum(layers),
            state: z.enum([
              "reported",
              "warning",
              "pending",
              "failed",
              "stale",
              "unknown",
              "unverified",
              "not_applicable",
            ]),
            sampled_at: z.iso.datetime().nullable(),
          })
          .strict(),
      )
      .length(layers.length),
  })
  .strict();
export function nodeHealthEvidence(
  machine: Pick<
    Machine,
    "enrollment_state" | "last_received_at" | "heartbeat" | "desired_revision"
  >,
  node: {
    node_id: string;
    revision: number;
    paused: boolean;
    archived_at: string | null;
    tls_required?: boolean;
  },
  snapshot: AgentPresence | null,
  now: number,
  dns?: z.infer<typeof nodeDNSObservationSchema>,
  comparison?: z.infer<typeof dnsComparisonSchema>,
) {
  const connection = machineConnectionState(machine, now),
    h = machine.heartbeat,
    age = h ? now - Date.parse(h.sampled_at) : Infinity;
  const fresh =
    connection === "connected" &&
    h !== null &&
    Number.isFinite(age) &&
    age >= 0 &&
    age <= 90000;
  const matches = fresh && h!.applied_revision === machine.desired_revision;
  const observation = snapshot?.nodes.find(
    (n) => n.node_id === node.node_id && n.revision === node.revision,
  );
  const cert =
      node.tls_required === false ? undefined : observation?.certificate,
    certCurrent = presenceState(machine, snapshot, now) === "current";
  const state = (
    layer: (typeof layers)[number],
    value: z.infer<typeof nodeHealthSchema>["layers"][number]["state"],
    sampled_at: string | null = null,
  ) => ({ layer, state: value, sampled_at });
  const rows = [
    state(
      "control",
      connection === "connected"
        ? "reported"
        : connection === "stale"
          ? "stale"
          : "unknown",
      machine.last_received_at,
    ),
    state(
      "configuration",
      fresh ? (matches ? "reported" : "pending") : "unknown",
      h?.sampled_at ?? null,
    ),
    state(
      "core",
      !fresh
        ? "unknown"
        : h!.core_state === "failed"
          ? "failed"
          : !matches
            ? "pending"
            : h!.core_state === "running" ||
                (node.paused && h!.core_state === "stopped")
              ? "reported"
              : "pending",
      h?.sampled_at ?? null,
    ),
    state(
      "certificate",
      node.tls_required === false
        ? "not_applicable"
        : !cert
          ? "unknown"
          : !certCurrent
            ? "stale"
            : Date.parse(cert.not_after) < now ||
                Date.parse(cert.not_before) > now
              ? "failed"
              : cert.reload_state === "retained_previous"
                ? "warning"
                : "reported",
      node.tls_required === false ? null : (snapshot?.sampled_at ?? null),
    ),
    state(
      "dns",
      comparison?.state === "mismatch"
        ? "failed"
        : comparison?.state === "needs_review" ||
            comparison?.state === "unavailable"
          ? "unknown"
          : !dns || dns.state === "never"
            ? "unverified"
            : dns.state === "not_applicable"
              ? "not_applicable"
              : dns.state === "stale"
                ? "stale"
                : dns.state !== "current"
                  ? "unknown"
                  : dns.observation?.results.some((r) => r.state === "error")
                    ? "unknown"
                    : dns.observation?.results.some(
                          (r) => r.state === "resolved" && r.records.length,
                        )
                      ? "reported"
                      : "failed",
      dns?.observation?.checked_at ?? null,
    ),
    state("listener", "unverified"),
    state("handshake", "unverified"),
    state("egress", "unverified"),
  ];
  if (node.archived_at)
    for (const row of rows) {
      row.state = "not_applicable";
      row.sampled_at = null;
    }
  const overall = node.archived_at
    ? "archived"
    : node.paused
      ? "maintenance"
      : rows.some((r) => r.state === "failed" || r.state === "warning")
        ? "attention"
        : fresh && matches && h?.core_state === "running"
          ? "partial"
          : "unknown";
  const times = [
    now + 90000,
    ...(dns?.state === "current" && dns.valid_until
      ? [Date.parse(dns.valid_until)]
      : []),
    ...(fresh
      ? [
          Date.parse(machine.last_received_at!) + 90000,
          Date.parse(h!.sampled_at) + 90000,
        ]
      : []),
    ...(certCurrent && cert
      ? [
          Date.parse(snapshot!.sampled_at) + 90000,
          ...(Date.parse(cert.not_after) > now
            ? [Date.parse(cert.not_after)]
            : []),
        ]
      : []),
  ];
  return {
    mode: node.archived_at ? "archived" : node.paused ? "paused" : "active",
    overall,
    layers: rows,
    valid_until: new Date(Math.max(now, Math.min(...times))).toISOString(),
  } as Pick<
    z.infer<typeof nodeHealthSchema>,
    "mode" | "overall" | "layers" | "valid_until"
  >;
}
