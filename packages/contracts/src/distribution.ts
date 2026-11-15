import { z } from "zod";
import { sourceUsageResponseSchema, sourceUsageBatchInputSchema, sourceUsageBatchResponseSchema } from "./source-usage.ts";
import { distributionPolicySchema } from "./distribution-policy.ts";
export { distributionPolicySchema, defaultDistributionPolicy, type DistributionPolicy } from "./distribution-policy.ts";
export const distributionStatusSchema = distributionPolicySchema.extend({
  id: z.uuid(),
  revision: z.number().int().positive(),
  index_ready: z.boolean(),
  effective_policy: distributionPolicySchema,
  active_ip_count: z.number().int().nonnegative(),
  sources: z.array(z.object({ id: z.uuid(), name: z.string() }).strict()),
});
export const distributionMergeSchema = z
  .object({
    target_source_id: z.uuid(),
    target_revision: z.number().int().positive(),
  })
  .strict();
export type DistributionStatus = z.infer<typeof distributionStatusSchema>;
export const distributionOperations = [
  { id: "getSourceUsageSummaries", method: "POST", path: "/api/v1/source-usage/summaries", authentication: "session_or_key" },
  { id: "getSourceUsage", method: "GET", path: "/api/v1/sources/{id}/usage", authentication: "session_or_key" },
  {
    id: "getSourceDistribution",
    method: "GET",
    path: "/api/v1/sources/{id}/distribution",
    authentication: "session_or_key",
  },
  {
    id: "setSourceDistribution",
    method: "PUT",
    path: "/api/v1/sources/{id}/distribution",
    authentication: "session_or_key",
  },
  {
    id: "mergeSourceDistribution",
    method: "POST",
    path: "/api/v1/sources/{id}/distribution/merge",
    authentication: "session_or_key",
  },
] as const;
export const distributionRequestSchemas = {
  getSourceUsageSummaries: sourceUsageBatchInputSchema,
  setSourceDistribution: distributionPolicySchema,
  mergeSourceDistribution: distributionMergeSchema,
};
export const distributionResponseSchemas = {
  SourceUsageSummaries: sourceUsageBatchResponseSchema,
  SourceUsage: sourceUsageResponseSchema,
  SourceDistribution: distributionStatusSchema,
};
export const distributionResponseNames: Record<string, string> = {
  getSourceUsage: "SourceUsage",
  getSourceUsageSummaries: "SourceUsageSummaries",
  getSourceDistribution: "SourceDistribution",
  setSourceDistribution: "Ok",
  mergeSourceDistribution: "Ok",
};
export const distributionOperationScopes = {
  getSourceUsage: "sharing:usage:read",
  getSourceUsageSummaries: "sharing:usage:read",
  getSourceDistribution: "sources:read",
  setSourceDistribution: "sources:policy",
  mergeSourceDistribution: "sources:policy",
} as const;
