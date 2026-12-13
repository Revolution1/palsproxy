import { z } from "zod";
import { distributionPolicySchema } from "./distribution-policy.ts";

export const sourceUsageAuthorizationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("owner") }).strict(),
  z.object({ kind: z.literal("circle") }).strict(),
  z
    .object({
      kind: z.literal("groups"),
      groups: z
        .array(z.object({ id: z.uuid(), name: z.string() }).strict())
        .min(1)
        .max(20),
    })
    .strict(),
  z.object({ kind: z.literal("none") }).strict(),
]);
export const sourceUsageAccessReasonSchema = z.enum([
  "available",
  "member_inactive",
  "source_archived",
  "distribution_paused",
  "excluded",
  "private",
  "not_in_shared_group",
]);

// Account-wide counts only. Never return IP keys, foreign source IDs or per-member IP guesses.
export const sourceUsageBudgetSchema = distributionPolicySchema
  .extend({
    active_ip_count: z.number().int().nonnegative(),
    index_ready: z.boolean(),
    capacity: z.enum(["index_pending", "unlimited", "available", "full"]),
    observed_at: z.number().int().nonnegative(),
    window_start: z.number().int().nonnegative(),
  })
  .strict()
  .refine(
    (b) =>
      b.capacity ===
      (!b.index_ready
        ? "index_pending"
        : !b.enabled
          ? "unlimited"
          : b.active_ip_count >= b.max_unique_ips
            ? "full"
            : "available"),
  );
export const sourceUsageSummarySchema = z
  .object({
    source_kind: z.enum(["manual", "subscription_url", "managed"]),
    source_revision: z.number().int().positive(),
    visibility: z.enum(["private", "circle", "groups"]),
    source_status: z.enum(["active", "archived"]),
    distribution_paused: z.boolean(),
    node_count: z.number().int().nonnegative().nullable(),
    last_distributed_at: z
      .number()
      .int()
      .nonnegative()
      .nullable()
      .default(null),
    total_members: z.number().int().nonnegative(),
    bound_members: z.number().int().nonnegative(),
    distributed_members: z.number().int().nonnegative(),
    bound_never_distributed_members: z.number().int().nonnegative(),
    active_subscriptions: z.number().int().nonnegative(),
    paused_subscriptions: z.number().int().nonnegative(),
  })
  .strict()
  .refine(
    (s) =>
      s.bound_members <= s.total_members &&
      s.distributed_members <= s.total_members &&
      s.bound_never_distributed_members <= s.bound_members,
  );

// Download attempts are attributed to the subscription owner, not an observed device.
export const sourceUsageMemberSchema = z
  .object({
    member_id: z.uuid(),
    display_name: z.string(),
    current_access: z.enum(["available", "unavailable"]),
    access_reason: sourceUsageAccessReasonSchema,
    authorization: sourceUsageAuthorizationSchema,
    is_excluded: z.boolean(),
    active_subscriptions: z.number().int().nonnegative(),
    paused_subscriptions: z.number().int().nonnegative(),
    distribution_count: z.number().int().nonnegative(),
    first_distributed_at: z.number().int().nonnegative().nullable(),
    last_distributed_at: z.number().int().nonnegative().nullable(),
  })
  .strict()
  .refine(
    (row) =>
      row.distribution_count === 0
        ? row.first_distributed_at === null && row.last_distributed_at === null
        : row.first_distributed_at !== null &&
          row.last_distributed_at !== null &&
          row.last_distributed_at >= row.first_distributed_at,
    { message: "Distribution timestamps must match the recorded attempts" },
  )
  .refine(
    (row) =>
      (row.current_access === "available") ===
      (row.access_reason === "available"),
    { message: "Access must match its reason" },
  )
  .refine(
    (row) =>
      !(
        row.current_access === "available" && row.authorization.kind === "none"
      ) &&
      !(row.is_excluded && row.authorization.kind !== "none") &&
      !(row.access_reason === "excluded" && !row.is_excluded),
  );

export const sourceUsageResponseSchema = z
  .object({
    observed_at: z.number().int().nonnegative(),
    summary: sourceUsageSummarySchema,
    budget: sourceUsageBudgetSchema.nullable(),
    items: z.array(sourceUsageMemberSchema).max(50),
    next_cursor: z.uuid().nullable(),
  })
  .strict()
  .refine(
    (r) =>
      (r.summary.source_kind === "managed") === (r.budget === null) &&
      (!r.budget ||
        r.budget.window_start ===
          r.budget.observed_at - r.budget.window_seconds) &&
      r.items.length <= r.summary.total_members &&
      new Set(r.items.map((m) => m.member_id)).size === r.items.length,
  );
export type SourceUsageMember = z.infer<typeof sourceUsageMemberSchema>;
export type SourceUsageResponse = z.infer<typeof sourceUsageResponseSchema>;

export const sourceUsageBatchInputSchema = z
  .object({
    sources: z
      .array(
        z
          .object({ id: z.uuid(), revision: z.number().int().positive() })
          .strict(),
      )
      .min(1)
      .max(50)
      .refine(
        (sources) =>
          new Set(sources.map((source) => source.id)).size === sources.length,
      ),
  })
  .strict();
export const sourceUsageBatchResponseSchema = z
  .object({
    observed_at: z.number().int().nonnegative(),
    items: z
      .array(
        z
          .object({
            source_id: z.uuid(),
            summary: sourceUsageSummarySchema,
            budget: sourceUsageBudgetSchema.nullable(),
          })
          .strict()
          .refine(
            (item) =>
              (item.summary.source_kind === "managed") ===
              (item.budget === null),
          ),
      )
      .min(1)
      .max(50),
  })
  .strict();
export type SourceUsageBatchInput = z.infer<typeof sourceUsageBatchInputSchema>;
export type SourceUsageBatchResponse = z.infer<
  typeof sourceUsageBatchResponseSchema
>;
