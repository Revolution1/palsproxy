import { z } from "zod";
import { byteCounterSchema } from "./agent-usage.ts";

const unit = z.enum(["GB", "GiB", "B"]).optional();
const positive = byteCounterSchema.refine((v) => v !== "0");
const zone = z
  .string()
  .min(1)
  .max(100)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  });
export const subscriptionQuotaSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("unlimited") }).strict(),
  z.object({ mode: z.literal("once"), bytes: positive, unit }).strict(),
  z
    .object({
      mode: z.literal("monthly"),
      bytes: positive,
      unit,
      reset_day: z.number().int().min(1).max(31),
      timezone: zone,
    })
    .strict(),
]);
export type SubscriptionQuota = z.infer<typeof subscriptionQuotaSchema>;
export const quotaAdjustmentSchema = z
  .object({ period: z.string().min(1).max(40), bytes: positive })
  .strict();
export const quotaSummarySchema = z
  .object({
    unit,
    period: z.string(),
    start: z.number().int().nullable(),
    reset_at: z.number().int().nullable(),
    extra: byteCounterSchema,
    limit: byteCounterSchema.nullable(),
    remaining: byteCounterSchema.nullable(),
    up: byteCounterSchema,
    down: byteCounterSchema,
    charged_up: byteCounterSchema,
    charged_down: byteCounterSchema,
    sampled_at: z.string().nullable(),
    since: z.string().nullable(),
    exhausted: z.boolean(),
    expired: z.boolean(),
    partial: z.boolean(),
  })
  .strict();
export type QuotaSummary = z.infer<typeof quotaSummarySchema>;

// Input is decimal. Never round a fraction of a byte or pass through a float.
export function quotaBytes(input: string, unit: "GB" | "GiB" | "B") {
  if (!/^\d{1,19}(?:\.\d{1,30})?$/.test(input)) return null;
  const [whole, fraction = ""] = input.split(".");
  const scaled =
    BigInt(whole + fraction) *
    { GB: 1000000000n, GiB: 1073741824n, B: 1n }[unit];
  const divisor = 10n ** BigInt(fraction.length);
  const bytes = scaled / divisor;
  return scaled % divisor === 0n && bytes > 0n && bytes <= 9223372036854775807n
    ? String(bytes)
    : null;
}
