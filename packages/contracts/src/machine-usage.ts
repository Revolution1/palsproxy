import { z } from "zod";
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

const receivedUsagePeriodSchema = z.object({
  from: z.iso.datetime(),
  upload_bytes: bytes,
  download_bytes: bytes,
  total_bytes: bytes,
  batch_count: z.number().int().nonnegative(),
}).strict();
export const machineUsageSummarySchema = z.object({
  machine_id: z.uuid(),
  basis: z.literal("received_deduplicated_deltas"),
  timezone: z.literal("UTC"),
  observed_at: z.iso.datetime(),
  day: receivedUsagePeriodSchema,
  month: receivedUsagePeriodSchema,
}).strict();
