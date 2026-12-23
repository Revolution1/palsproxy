import { z } from "zod";

export const activityIdSchema = z.union([
  z.uuid(),
  z.string().regex(/^[a-f0-9]{64}$/),
]);
export const activityObjectSchema = z.enum([
  "operation",
  "notice",
  "source",
  "subscription",
  "machine",
  "node",
  "recipe",
  "group",
  "member",
  "api_key",
  "invitation",
  "auth",
  "sessions",
  "site",
  "egress",
  "instance",
  "agent",
]);
export const activityResultSchema = z.enum([
  "recorded",
  "failed",
  "queued",
  "cancelled",
  "succeeded",
]);

export const activityFiltersSchema = z
  .object({
    object: activityObjectSchema.optional(),
    result: activityResultSchema.optional(),
    resource_id: z.string().min(1).max(128).optional(),
    from: z.iso.datetime().optional(),
    to: z.iso.datetime().optional(),
  })
  .strict()
  .refine(
    (value) =>
      !value.from || !value.to || Date.parse(value.from) < Date.parse(value.to),
    { message: "Invalid activity time range", path: ["to"] },
  );
export type ActivityFilters = z.infer<typeof activityFiltersSchema>;
export const activityTargetSchema = z
  .object({
    kind: z.enum([
      "source",
      "subscription",
      "subscription_link",
      "subscription_generation",
      "machine",
      "node",
      "recipe",
      "group",
      "member",
      "account",
      "api_key",
      "invitation",
      "site",
    ]),
    id: z.string().min(1).max(128),
    name: z.string().max(200).nullable(),
    parent_id: z.uuid().nullable(),
    version: z.number().int().positive().nullable(),
  })
  .strict();
