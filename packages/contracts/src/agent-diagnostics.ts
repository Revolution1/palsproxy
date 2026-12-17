import { z } from "zod";
import { agentLogSchema } from "./machines.ts";
import { sourceProtocolSchema } from "./protocols.ts";

export const notificationsHeader = "PalsProxy-Notifications";
export const bootHeader = "PalsProxy-Agent-Boot";
export const logQueryHeader = "PalsProxy-Log-Query";
const timestamp = agentLogSchema.shape.at;
const cursor = z.strictObject({ at: timestamp, id: z.int().positive() });
export const diagnosticFilters = [
  "all",
  "problems",
  "connections",
  "control",
] as const;
const fields = {
  from: timestamp,
  until: timestamp,
  filter: z.enum(diagnosticFilters),
  before: cursor.optional(),
};
const range = (q: {
  from: number;
  until: number;
  before?: z.infer<typeof cursor>;
}) =>
  q.until > q.from &&
  q.until - q.from <= 86400 &&
  (!q.before || (q.before.at >= q.from && q.before.at < q.until));
export const diagnosticQuerySchema = z
  .strictObject({ ...fields, wait_for_agent: z.boolean().optional() })
  .refine(range);
export const diagnosticTaskSchema = z
  .strictObject({ id: z.uuid(), ...fields })
  .refine(range);
export const diagnosticPageSchema = z.strictObject({
  items: z
    .array(
      agentLogSchema.extend({
        id: z.int().positive(),
        code: z.enum([
          ...agentLogSchema.shape.code.options,
          "managed_stopped",
          "events_dropped",
          "connection_opened",
          "handshake_failed",
          "reality_failed",
          "outbound_connected",
          "outbound_failed",
        ]),
        node_id: z.uuid().optional(),
        protocol: z
          .enum([
            ...sourceProtocolSchema.exclude(["ss"]).options,
            "shadowsocks",
          ])
          .optional(),
        reason: z
          .enum([
            "dns",
            "timeout",
            "refused",
            "reset",
            "interrupted",
            "network",
          ])
          .optional(),
        count: z.int().positive(),
      }),
    )
    .max(50),
  next: cursor.nullable(),
  unavailable: z.boolean(),
});
export const diagnosticAnswerSchema = z.strictObject({
  id: z.uuid(),
  boot_id: z.uuid(),
  page: diagnosticPageSchema,
});
export const diagnosticAckSchema = z.strictObject({
  next: diagnosticTaskSchema.nullable(),
});
export type DiagnosticTask = z.infer<typeof diagnosticTaskSchema>;
export type DiagnosticQuery = z.infer<typeof diagnosticQuerySchema>;
export type DiagnosticPage = z.infer<typeof diagnosticPageSchema>;
export type DiagnosticAnswer = z.infer<typeof diagnosticAnswerSchema>;
