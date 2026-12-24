import { z } from "zod";
import { releaseVersionSchema } from "./release.ts";
import { pair } from "./recommendations.ts";

const commit = z.string().regex(/^[a-f0-9]{40}$/);
const sha = z.string().regex(/^[a-f0-9]{64}$/);
export const upgradeSourceSchema = pair.extend({
  worker_version: z.uuid(),
  deployment_sha256: sha,
  tool_commit: commit,
});
export type UpgradeSource = z.infer<typeof upgradeSourceSchema>;
export const upgradePlanSchema = z.strictObject({
  worker_sha256: sha.optional(),
  source: upgradeSourceSchema,
  target: pair.extend({ deployment_commit: commit, deployment_sha256: sha }),
  previous: z.uuid().nullable(),
});
export type UpgradePlan = z.infer<typeof upgradePlanSchema>;
export const upgradeSteps = [
  "queued",
  "preparing",
  "backup",
  "migrating",
  "rpc",
  "checking",
  "switching",
  "verifying",
] as const;
export const patchPolicySchema = z.strictObject({
  hour_utc: z.int().min(0).max(23).nullable(),
  revision: z.uuid().nullable(),
});
export type PatchPolicy = z.infer<typeof patchPolicySchema>;
// Only stable codes cross the build boundary. Never send provider or process output.
export const upgradeFailureSchema = z.enum([
  "trigger",
  "expired",
  "approval",
  "release",
  "database_target",
  "database_ca",
  "migration_history",
  "rpc_ownership",
  "manual_database",
  "backup",
  "database",
  "cutover",
  "build",
]);
export const upgradeReceiptSchema = z.strictObject({
  id: z.uuid(),
  automatic: z.boolean().optional(),
  reason: upgradeFailureSchema.optional(),
  plan: upgradePlanSchema,
  step: z.enum(upgradeSteps),
  state: z.enum(["running", "failed", "unknown", "succeeded"]),
  expires_at: z.int(),
  updated_at: z.int(),
  backup_sha256: sha.optional(),
  database: z.enum([
    "unchecked",
    "unchanged",
    "migrated",
    "installed",
    "verified",
    "skipped",
  ]),
});
export type UpgradeReceipt = z.infer<typeof upgradeReceiptSchema>;
export const releasePolicySchema = z
  .strictObject({
    channel: z.enum(["stable", "preview"]),
    mode: z.enum(["automatic", "manual"]),
    approved: releaseVersionSchema.nullable(),
    revision: z.uuid().nullable(),
  })
  .refine(
    (p) =>
      !p.approved ||
      (p.mode === "manual" &&
        (!p.approved.includes("-") ||
          (p.channel === "preview" && /-rc\.[1-9]\d*$/.test(p.approved)))),
  );
export type ReleasePolicy = z.infer<typeof releasePolicySchema>;

export const upstreamRequestSchema = z.strictObject({
  version: releaseVersionSchema,
  deployment: commit,
  revision: z.uuid(),
});
export type UpstreamRequest = z.infer<typeof upstreamRequestSchema>;
export const upstreamBuildSchema = z.strictObject({
  version: releaseVersionSchema,
  state: z.enum(["running", "failed", "expired", "succeeded"]),
  started_at: z.int().nonnegative(),
});
export type UpstreamBuild = z.infer<typeof upstreamBuildSchema>;

// Discovery is advisory. Only the upgrade plan or the production build can deploy.
export const availableUpdateSchema = z.discriminatedUnion("source", [
  z.strictObject({
    source: z.literal("upstream"),
    current: releaseVersionSchema,
    channel: z.enum(["stable", "preview"]),
    version: releaseVersionSchema.nullable(),
    // Missing means the production hook is not configured. Null means not ready.
    deployment: commit.nullable().optional(),
  }),
  z.strictObject({
    source: z.literal("recommended"),
    status: z.enum(["current", "upgrade", "agentUpdate", "review", "paused"]),
    target: pair.nullable(),
    withdrawn: z
      .strictObject({ "zh-CN": z.string(), en: z.string() })
      .optional(),
  }),
  z.strictObject({ source: z.literal("unverified") }),
  z.strictObject({ source: z.literal("unavailable") }),
]);
export type AvailableUpdate = z.infer<typeof availableUpdateSchema>;

export const siteUpgradeSchema = z.strictObject({
  current: upgradeSourceSchema.nullable(),
  upstream: z
    .strictObject({
      version: releaseVersionSchema,
      agent: releaseVersionSchema,
      policy: releasePolicySchema,
      build: upstreamBuildSchema.optional(),
    })
    .optional(),
  patch_policy: patchPolicySchema.optional(),
  manual_reason: z
    .enum(["d1", "unlocked", "configuration", "agent", "path"])
    .optional(),
  patch_eligible: z.boolean().optional(),
  status: z.enum(["upstream", "manual", "current", "unavailable", "ready", "busy"]),
  plan: upgradePlanSchema.nullable(),
  receipt: upgradeReceiptSchema.nullable(),
});
export type SiteUpgrade = z.infer<typeof siteUpgradeSchema>;

// Private build protocol. No provider URLs, logs, commands or credentials in receipts.
export const buildEventSchema = z
  .strictObject({
    build: z.uuid(),
    worker_version: z.uuid().optional(),
    tool_commit: commit,
    action: z.enum([
      "claim",
      "backup",
      "migrating",
      "rpc",
      "checking",
      "switching",
      "verifying",
      "failed",
      "unknown",
      "succeeded",
      "inspect",
    ]),
    id: z.uuid().optional(),
    reason: upgradeFailureSchema.optional(),
    backup_sha256: sha.optional(),
  })
  .refine((e) => !e.reason || e.action === "failed" || e.action === "unknown");
export type BuildEvent = z.infer<typeof buildEventSchema>;
