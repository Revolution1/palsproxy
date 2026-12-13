import { z } from "zod";

export const sourceLifecycleActionSchema = z.enum([
  "pause_refresh",
  "resume_refresh",
  "pause_distribution",
  "resume_distribution",
  "archive",
  "restore",
  "delete",
]);
export const sourceLifecycleInputSchema = z
  .object({
    action: sourceLifecycleActionSchema,
    impact_token: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export type SourceLifecycleAction = z.infer<typeof sourceLifecycleActionSchema>;
export const affectedMemberSchema = z.object({ id: z.uuid(), display_name: z.string().max(80) }).strict();

export const sourceImpactSchema = z
  .object({
    source_id: z.uuid(),
    revision: z.number().int().positive(),
    active_subscriptions: z.number().int().nonnegative(),
    paused_subscriptions: z.number().int().nonnegative(),
    members: z.number().int().nonnegative(),
    affected_members: z.array(affectedMemberSchema).max(50),
    other_subscriptions: z.number().int().nonnegative(),
    own_subscriptions: z
      .array(
        z
          .object({
            id: z.uuid(),
            name: z.string(),
            status: z.enum(["active", "paused"]),
          })
          .strict(),
      )
      .max(50),
    own_subscriptions_total: z.number().int().nonnegative(),
    active_sync_jobs: z.number().int().nonnegative(),
    managed_nodes: z.number().int().nonnegative(),
    impact_token: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
