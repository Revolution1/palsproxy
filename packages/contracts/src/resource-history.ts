import { z } from "zod";
import { machineResourcesSchema } from "./machines.ts";
const timestamp = z.iso.datetime({ precision: 3 });
export const resourceHistoryQuerySchema = z
  .object({ from: timestamp, to: timestamp })
  .strict()
  .refine(
    (v) =>
      Date.parse(v.to) > Date.parse(v.from) &&
      Date.parse(v.to) - Date.parse(v.from) <= 86400000,
  );
export const resourceHistorySchema = z
  .object({
    machine_id: z.uuid(),
    from: timestamp,
    to: timestamp,
    retained_from: timestamp,
    points: z
      .array(
        z
          .object({
            boot_id: z.uuid(),
            sequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
            sampled_at: z.iso.datetime(),
            received_at: timestamp,
            resources: machineResourcesSchema.nullable(),
          })
          .strict(),
      )
      .max(20000),
  })
  .strict();
