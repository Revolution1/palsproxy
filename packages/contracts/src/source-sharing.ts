import { z } from "zod";
import { sourceSharingSchema } from "./sources.ts";
import {
  distributionPolicySchema,
  distributionStatusSchema,
} from "./distribution.ts";

// null leaves the account policy untouched. Its revision is separate from the source's.
export const sourceSharingProposalSchema = z
  .object({
    sharing: sourceSharingSchema,
    distribution: z
      .object({
        revision: z.number().int().positive(),
        policy: distributionPolicySchema,
      })
      .strict()
      .nullable(),
  })
  .strict();
export const sourceSharingSaveSchema = sourceSharingProposalSchema.extend({
  preview_token: z.string().regex(/^[a-f0-9]{64}$/),
});
const audienceMember = z
  .object({ id: z.uuid(), display_name: z.string() })
  .strict();
export const sourceSharingPreviewSchema = z
  .object({
    source_id: z.uuid(),
    revision: z.number().int().positive(),
    proposal: sourceSharingProposalSchema,
    before_count: z.number().int().nonnegative(),
    after_count: z.number().int().nonnegative(),
    added_count: z.number().int().nonnegative(),
    removed_count: z.number().int().nonnegative(),
    added: z.array(audienceMember).max(50),
    removed: z.array(audienceMember).max(50),
    sharing_adjusted: z.boolean(),
    distribution_available: z.boolean(),
    policy_status: distributionStatusSchema.nullable(),
    preview_token: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export type SourceSharingProposal = z.infer<typeof sourceSharingProposalSchema>;
export type SourceSharingPreview = z.infer<typeof sourceSharingPreviewSchema>;
export const sourceSharingOperations = [
  {
    id: "previewSourceSharing",
    method: "POST",
    path: "/api/v1/sources/{id}/sharing/preview",
    authentication: "session_or_key",
  },
  {
    id: "saveSourceSharing",
    method: "PUT",
    path: "/api/v1/sources/{id}/sharing",
    authentication: "session_or_key",
  },
] as const;
export const sourceSharingRequests = {
  previewSourceSharing: sourceSharingProposalSchema,
  saveSourceSharing: sourceSharingSaveSchema,
};
export const sourceSharingResponses = {
  SourceSharingPreview: sourceSharingPreviewSchema,
};
export const sourceSharingResponseNames = {
  previewSourceSharing: "SourceSharingPreview",
  saveSourceSharing: "Ok",
};
export const sourceSharingScopes = {
  previewSourceSharing: "sources:share",
  saveSourceSharing: "sources:share",
} as const;
