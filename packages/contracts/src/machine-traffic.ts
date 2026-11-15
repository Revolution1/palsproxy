import { z } from "zod";
const timestamp = z.iso.datetime({ precision: 3 });
export const machineTrafficQuerySchema = z
  .object({ node_id: z.uuid(), from: timestamp, to: timestamp })
  .strict()
  .refine(
    (v) =>
      Date.parse(v.to) > Date.parse(v.from) &&
      Date.parse(v.to) - Date.parse(v.from) <= 86400000,
  );
const decimal = z.string().regex(/^(0|[1-9][0-9]*)$/);
export const machineTrafficSchema = z
  .object({
    machine_id: z.uuid(),
    node_id: z.uuid(),
    from: timestamp,
    to: timestamp,
    basis: z.literal("sample_interval_deltas"),
    history_removed_through: z.iso.datetime().nullable(),
    history_truncated: z.boolean(),
    points: z
      .array(
        z
          .object({
            node_id: z.uuid(),
            epoch: z.string(),
            sampled_at: z.iso.datetime(),
            interval_start: z.iso.datetime().nullable(),
            duration_ns: decimal.nullable(),
            upload_bytes: decimal.nullable(),
            download_bytes: decimal.nullable(),
            missing_reason: z
              .enum(["baseline", "gap", "conflict", "counter_regression"])
              .nullable(),
          })
          .strict(),
      )
      .max(2000),
  })
  .strict();
