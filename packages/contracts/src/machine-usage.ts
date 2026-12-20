import { z } from "zod";
import { byteCounterSchema } from "./agent-usage.ts";

export const machineCalibrationSchema = z
  .object({
    period_start: z.iso.datetime(),
    used_bytes: byteCounterSchema.nullable(),
  })
  .strict();
export type MachineCalibration = z.infer<typeof machineCalibrationSchema>;

const bytes = z.string().regex(/^(0|[1-9][0-9]*)$/);
export const machineUsageCursorSchema = z.string().refine((value) => {
  const [node, member, ...rest] = value.split("/");
  return (
    rest.length === 0 &&
    z.uuid().safeParse(node).success &&
    z.uuid().safeParse(member).success
  );
});
export const machineUsageSchema = z
  .object({
    machine_id: z.uuid(),
    basis: z.literal("reported_epoch_high_watermarks"),
    items: z
      .array(
        z
          .object({
            node_id: z.uuid(),
            node_name: z.string(),
            archived: z.boolean(),
            member_id: z.uuid(),
            display_name: z.string(),
            upload_bytes: bytes,
            download_bytes: bytes,
            last_sampled_at: z.iso.datetime(),
          })
          .strict(),
      )
      .max(50),
    next_cursor: machineUsageCursorSchema.nullable(),
  })
  .strict();

const receivedUsagePeriodSchema = z
  .object({
    from: z.iso.datetime(),
    upload_bytes: bytes,
    download_bytes: bytes,
    total_bytes: bytes,
    batch_count: z.number().int().nonnegative(),
  })
  .strict();
export const machineUsageSummarySchema = z
  .object({
    machine_id: z.uuid(),
    basis: z.literal("received_deduplicated_deltas"),
    timezone: z.literal("UTC"),
    observed_at: z.iso.datetime(),
    day: receivedUsagePeriodSchema,
    month: receivedUsagePeriodSchema,
  })
  .strict();

const transfer = z.object({ up: bytes, down: bytes });
const totals = z.object({
  day: transfer,
  month: transfer,
  lifetime: transfer.nullable(),
});
export const trafficSchema = z.object({
  items: z.array(
    totals.extend({
      id: z.uuid(),
      owner: z.boolean(),
      reported: z.boolean(),
      active: z.number().int(),
      quota: z
        .object({
          limit: bytes,
          used: bytes,
          revision: z.number().int().positive(),
          period_start: z.iso.datetime(),
          calibrated_at: z.iso.datetime().nullable(),
          calibrated_bytes: byteCounterSchema.nullable(),
          multiplier: z.union([z.literal(1), z.literal(2)]),
          reported: z.boolean(),
          partial: z.boolean(),
          reset_day: z.number(),
        })
        .nullable(),
      subscriptions: z
        .array(
          z.object({
            day: transfer,
            month: transfer,
            lifetime: transfer,
            node: z.uuid(),
            node_name: z.string(),
            member: z.uuid(),
            display: z.string(),
            reference: z.string(),
            name: z.string().nullable(),
          }),
        )
        .optional(),
      rows: z.array(
        totals.extend({
          node: z.uuid(),
          name: z.string(),
          member: z.uuid(),
          display: z.string(),
        }),
      ),
    }),
  ),
});
export type Traffic = z.infer<typeof trafficSchema>["items"][number];
