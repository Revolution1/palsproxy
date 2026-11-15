import { z } from "zod";
export const recipeDeletionSchema = z
  .object({
    id: z.uuid(),
    revision: z.number().int().positive(),
    version_count: z.number().int().positive(),
    has_subscriptions: z.boolean(),
    published_version: z.number().int().positive().nullable(),
    can_delete: z.boolean(),
    version: z.number().int().positive().optional(),
    remaining_version: z.number().int().positive().nullable().optional(),
  })
  .strict();

export const recipeVersionDeletedSchema = z
  .object({
    ok: z.literal(true),
    remaining_version: z.number().int().positive(),
  })
  .strict();
