import { releaseVersionSchema, updateFailureSchema } from "./release.ts";
import {machineCertificateSummarySchema} from "./machine-attention.ts";
import { z } from "zod";
import { sourceRecordSchema } from "./sources.ts";
export const machineRecordSchema = sourceRecordSchema;
export const machineDeleteImpactSchema = z
  .object({
    machine_revision: z.number().int().positive(),
    nodes: z.number().int().nonnegative(),
    subscriptions: z.number().int().nonnegative(),
    dns_nodes: z.number().int().nonnegative(),
    dns_pending: z.boolean(),
  })
  .strict();
export type MachineDeleteImpact = z.infer<typeof machineDeleteImpactSchema>;
export const machineDeleteSchema = z
  .object({ impact: machineDeleteImpactSchema, confirm: z.literal(true) })
  .strict();
export const machineRevokeSchema = z.object({}).strict();
export const machineEnrollmentIssueSchema = z.object({}).strict();
export const machineEnrollmentIssuedSchema = z
  .object({
    token: z.string().regex(/^pe_[A-Za-z0-9_-]{64}$/),
    machine_id: z.uuid(),
    revision: z.number().int().positive(),
    expires_at: z.number().int().nonnegative(),
  })
  .strict();

export const machineEnrollmentInputSchema = z
  .object({
    machine_token: z.string().regex(/^pm_[a-f0-9]{64}$/),
  })
  .strict();
export const machineEnrollmentResponseSchema = z
  .object({
    machine_id: z.uuid(),
    replayed: z.boolean(),
  })
  .strict();

export const machineInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
  })
  .strict();

export const machineResourcesSchema = z
  .object({
    scope: z.literal("system_visible"),
    cpu: z
      .object({
        percent: z.number().min(0).max(100),
        interval_ms: z.number().int().min(1).max(300000),
      })
      .strict()
      .nullable(),
    memory: z
      .object({
        total_bytes: z.string().regex(/^[1-9][0-9]{0,19}$/),
        available_bytes: z.string().regex(/^(0|[1-9][0-9]{0,19})$/),
        used_percent: z.number().min(0).max(100),
      })
      .strict()
      .refine(
        (v) =>
          BigInt(v.available_bytes) <= BigInt(v.total_bytes) &&
          BigInt(v.total_bytes) <= 18446744073709551615n,
      )
      .nullable(),
  })
  .strict();

export const agentLogLimit = 12;
// Logs are data, never arbitrary text from the host or a proxy engine.
export const agentLogSchema = z.strictObject({
  at: z.int().min(0).max(253402300799).describe("Agent clock, Unix seconds"),
  code: z.enum([
    "managed_started", "listeners_started", "no_listeners", "sync_ok", "sync_retry",
    "apply_failed", "listener_start_failed", "certificate_load_failed",
    "usage_retry", "usage_recovered", "certificate_idle", "certificate_prepared",
    "update_trial", "update_stage_failed", "update_rolled_back", "update_installed",
    "certificate_waiting_for_current_tasks", "certificate_awaiting_deployment",
    "certificate_poll_failed", "certificate_configuration_failed", "certificate_storage_failed",
    "certificate_submission_failed", "certificate_receive_failed",
  ]),
  revision: z.int().nonnegative().optional(),
  status: z.int().min(400).max(999).optional(),
});

// Machine identity comes from authentication, never from a report body.
export const machineHeartbeatSchema = z
  .object({
    auto_update: z.boolean().optional().describe("Managed by the local automatic update supervisor"),
    last_update: z.strictObject({
      at: z.int().min(0).max(253402300799),
      code: z.enum(["update_trial", "update_stage_failed", "update_installed", "update_rolled_back"]),
      version: releaseVersionSchema.optional(),
      detail: updateFailureSchema.optional(),
    }).optional().describe("Last Agent update attempt or result. Time in Unix seconds."),
    logs: z.array(agentLogSchema).max(agentLogLimit).optional()
      .describe("Recent managed Agent events for this boot, oldest first. Available in getMachine."),
    resources: machineResourcesSchema.optional(),
    observed_ip: z.union([z.ipv4(), z.ipv6()]).optional(),
    observed_region: z.string().regex(/^[A-Z]{2}$/).optional(),
    boot_id: z.uuid(),
    sequence: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    sampled_at: z.iso.datetime(),
    agent_version: z
      .string()
      .min(1)
      .max(80)
      .regex(/^[a-zA-Z0-9.+_-]+$/),
    applied_revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    core_state: z.enum([
      "not_configured",
      "starting",
      "running",
      "stopped",
      "failed",
      "unknown",
    ]),
  })
  .strict();

export const machineSchema = machineInputSchema
  .extend({
    certificate_summary:machineCertificateSummarySchema.nullable().default(null),
    node_counts: z.object({current:z.number().int().nonnegative(),paused:z.number().int().nonnegative(),archived:z.number().int().nonnegative()}).strict().refine(v=>v.paused<=v.current).nullable().default(null),
    record: machineRecordSchema.default({
      monthly_cost: null,
      currency: "CNY",
      monthly_traffic_gb: null,
      notes: "",
    }),
    id: z.uuid(),
    owner_id: z.uuid(),
    revision: z.number().int().positive(),
    enrollment_state: z.enum(["pending", "paired", "revoked"]),
    desired_revision: z.number().int().nonnegative(),
    last_received_at: z.iso.datetime().nullable(),
    heartbeat: machineHeartbeatSchema.nullable(),
    created_at: z.iso.datetime(),
  })
  .strict();

export type Machine = z.infer<typeof machineSchema>;
// The directory polls many servers at once. Only expose logs on the detail read.
const machineListItemSchema = machineSchema.extend({
  heartbeat: machineHeartbeatSchema.omit({ logs: true, last_update: true }).strip().nullable(),
});
export const machinesResponseSchema = z
  .object({
    items: z.array(machineListItemSchema).max(50),
    next_cursor: z.uuid().nullable(),
  })
  .strict();
export type MachineHeartbeat = z.infer<typeof machineHeartbeatSchema>;
export type MachineInput = z.infer<typeof machineInputSchema>;

/** Control-channel freshness only; never proxy health or online-member count. */
export function machineConnectionState(
  machine: Pick<Machine, "enrollment_state" | "last_received_at">,
  now: number,
): "pending" | "revoked" | "unknown" | "connected" | "stale" {
  if (machine.enrollment_state !== "paired") return machine.enrollment_state;
  if (!Number.isFinite(now) || machine.last_received_at === null)
    return "unknown";
  const received = Date.parse(machine.last_received_at);
  if (!Number.isFinite(received) || received > now) return "unknown";
  return now - received > 90_000 ? "stale" : "connected";
}

export function machineResourcesState(
  machine: Pick<Machine, "enrollment_state" | "last_received_at" | "heartbeat">,
  now: number,
): "current" | "stale" | "unavailable" {
  if (!machine.heartbeat?.resources) return "unavailable";
  const age = now - Date.parse(machine.heartbeat.sampled_at);
  return machineConnectionState(machine, now) === "connected" &&
    age >= 0 &&
    age <= 90000
    ? "current"
    : "stale";
}

export const machineListQuerySchema = z.object({
  cursor: z.uuid().optional(),
  q: z.string().trim().max(80).default(""),
  connection: z.enum(["all","pending","connected","stale","unknown","revoked"]).default("all"),
}).strict();
