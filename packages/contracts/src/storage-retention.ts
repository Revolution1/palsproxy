import { z } from "zod";
export const storageRetentionInputSchema = z
  .object({
    enabled: z.boolean(),
    budget_bytes: z.number().int().min(1000000).max(10000000000),
    high_percent: z.number().int().min(20).max(95),
    low_percent: z.number().int().min(10).max(90),
    minimum_days: z.number().int().min(8).max(365),
  })
  .strict()
  .refine((v) => v.low_percent <= v.high_percent - 5, {
    path: ["low_percent"],
    message: "invalid_watermarks",
  });
export type StorageRetentionInput = z.infer<typeof storageRetentionInputSchema>;
export const storageRetentionSchema = z
  .object({
    policy: storageRetentionInputSchema.safeExtend({
      revision: z.number().int().positive(),
    }),
    sampled_at: z.string().datetime(),
    effective_budget_bytes: z.number().int().positive(),
    maximum_budget_bytes: z.number().int().positive(),
    database_bytes: z.number().int().nonnegative(),
    status: z.enum(["idle", "pending", "reclaiming", "protected", "disabled"]),
    last_compacted_rows: z.number().int().nonnegative(),
    last_run_at: z.string().datetime().nullable(),
    protected_from: z.string().datetime(),
  })
  .strict();
