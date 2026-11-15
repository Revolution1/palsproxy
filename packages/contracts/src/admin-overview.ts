import { operationRowSchema } from "./operations.ts";
import { sourceAttentionReasonSchema } from "./source-governance.ts";
import { z } from "zod";
const count = z.number().int().nonnegative();
export const adminOverviewSchema = z
  .object({
    machine_attention: z
      .object({
        count,
        items: z
          .array(
            z
              .object({
                id: z.uuid(),
                name: z.string(),
                owner_id: z.uuid(),
                owner_name: z.string(),
                state: z.enum([
                  "pending",
                  "revoked",
                  "waiting",
                  "stale",
                  "failed",
                  "diagnostic",
                  "applying",
                ]),
              })
              .strict(),
          )
          .max(5),
      })
      .strict()
      .refine((value) => value.count >= value.items.length)
      .nullable()
      .default(null),
    operation_attention: z
      .object({
        counts: z
          .object({ sync: count, generation: count, script: count })
          .strict(),
        items: z
          .array(
            operationRowSchema.omit({
              revision: true,
              can_cancel: true,
              can_retry: true,
            }),
          )
          .max(5),
      })
      .strict()
      .refine(
        (value) =>
          value.counts.sync + value.counts.generation + value.counts.script >=
          value.items.length,
      )
      .nullable()
      .default(null),
    source_attention: z
      .object({
        count,
        items: z
          .array(
            z
              .object({
                id: z.uuid(),
                name: z.string(),
                owner_name: z.string(),
                reason: sourceAttentionReasonSchema,
              })
              .strict(),
          )
          .max(5),
      })
      .strict()
      .refine((value) => value.count >= value.items.length)
      .nullable()
      .default(null),
    recent_failures: z
      .array(
        z
          .object({
            id: z.uuid(),
            source_name: z.string(),
            owner_name: z.string(),
            finished_at: z.number().int(),
            error_code: z.string().nullable(),
          })
          .strict(),
      )
      .max(5),
    sampled_at: z.number().int(),
    active_members: count,
    suspended_members: count,
    active_invitations: count,
    sources: count,
    subscriptions: count,
    machines: count,
    paired_machines: count,
    sync_pending: count,
    sync_failed_24h: count,
  })
  .strict();
