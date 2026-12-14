import { z } from "zod";
export const databaseBudgetSchema = z
  .object({
    mode: z.enum(["off", "enforce"]),
    provider: z.enum(["d1", "postgres"]),
    basis: z.literal("project_local_accounting"),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reset_at: z.iso.datetime(),
    daily_write_rows: z.number().int().positive(),
    headroom_percent: z.number().int().min(0).max(90),
    pools: z.array(
      z
        .object({
          pool: z.enum(["ordinary", "recovery", "retention", "reads"]),
          spent: z.number().int().nonnegative(),
          held: z.number().int().nonnegative(),
          tripped: z.boolean(),
          limit: z.number().int().nonnegative(),
        })
        .strict(),
    ),
  })
  .strict();
