import { z } from "zod";
const timestamp = z.iso.datetime({ precision: 3 });
export const presenceHistoryQuerySchema = z
  .object({ node_id: z.uuid().optional(), from: timestamp, to: timestamp })
  .strict()
  .refine(
    (v) =>
      Date.parse(v.to) > Date.parse(v.from) &&
      Date.parse(v.to) - Date.parse(v.from) <= 86400000,
  );
export const presenceHistorySchema = z
  .object({
    machine_id: z.uuid(),
    node_id: z.uuid().nullable(),
    from: timestamp,
    to: timestamp,
    retained_from: timestamp,
    coverage: z.literal("core_excludes_loopback"),
    points: z
      .array(
        z
          .object({
            boot_id: z.uuid(),
            sequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
            applied_revision: z.number().int().nonnegative(),
            sampled_at: z.iso.datetime(),
            online_members: z.number().int().nonnegative().nullable(),
          })
          .strict(),
      )
      .max(20000),
  })
  .strict();
