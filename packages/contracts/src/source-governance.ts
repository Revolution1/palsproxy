import { z } from "zod";
export const sourceGovernanceInputSchema = z
  .object({
    action: z.enum(["quarantine", "release"]),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();
export type SourceGovernanceInput = z.infer<typeof sourceGovernanceInputSchema>;
export const sourceGovernanceInfoSchema = z
  .object({
    state: z.enum(["quarantined", "review", "clear"]),
    reason: z.string().max(500),
    updated_at: z.number().int(),
  })
  .strict();
export const managedSourceListSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            id: z.uuid(),
            name: z.string(),
            owner_id: z.uuid(),
            owner_name: z.string(),
            kind: z.enum(["manual", "subscription_url", "managed"]),
            visibility: z.enum(["private", "circle", "groups"]),
            status: z.enum(["active", "archived"]),
            revision: z.number().int().positive(),
            refresh_paused: z.boolean(),
            distribution_paused: z.boolean(),
            error_code: z.string().nullable(),
            governance: sourceGovernanceInfoSchema.nullable(),
          })
          .strict(),
      )
      .max(50),
    next_cursor: z.uuid().nullable(),
  })
  .strict();
export const sourceAttentionReasonSchema=z.enum(["quarantined","review","refresh_blocked","sync_failed","awaiting_first_sync"]);
export const managedSourceFiltersSchema = z
  .object({
    source_id:z.uuid().optional(),
    attention:z.union([z.literal("any"),sourceAttentionReasonSchema]).optional(),
    cursor: z.uuid().optional(),
    q: z.string().trim().max(100).optional(),
    state: z.enum(["quarantined", "review", "clear"]).optional(),
  })
  .strict();
