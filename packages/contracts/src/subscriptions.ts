import { z } from "zod";
import { recipeParameterValuesSchema } from "./recipe-parameters.ts";
import { sourceRecordSchema } from "./sources.ts";
import {
  subscriptionLinkOperations,
  subscriptionLinkRequests,
  subscriptionLinkResponses,
  subscriptionLinkResponseNames,
  subscriptionLinkScopes,
} from "./subscription-links.ts";
export const subscriptionTargetSchema = z.enum(["clash-meta", "sing-box", "surge"]);
export type SubscriptionTarget = z.infer<typeof subscriptionTargetSchema>;
export const subscriptionRecordSchema = sourceRecordSchema.nullable();
export const outputAliasesSchema = z
  .record(z.uuid(), z.string().trim().min(1).max(80))
  .refine((aliases) => Object.keys(aliases).length <= 100);
import { nodeSelectorSchema } from "./node-selection.ts";
export const sourceAliasSchema = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,47}$/);
export const subscriptionSourceLimit = 50;
export const outputInputsSchema = z
  .array(
    z
      .object({
        source_id: z.uuid(),
        source_alias: sourceAliasSchema.optional(),
        required: z.boolean(),
        selector: nodeSelectorSchema,
        output_aliases: outputAliasesSchema.optional(),
      })
      .strict(),
  )
  .min(1)
  .max(subscriptionSourceLimit)
  .refine((v) => new Set(v.map((s) => s.source_id)).size === v.length)
  .refine(v => { const aliases=v.flatMap(s=>s.source_alias?[s.source_alias]:[]);return new Set(aliases).size===aliases.length; }, {message:"duplicate_source_alias"});
export type OutputInputs = z.infer<typeof outputInputsSchema>;

export const subscriptionTemplateSchema = z
  .object({
    recipe_id: z.uuid(),
    params: recipeParameterValuesSchema.optional(),
    version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  })
  .strict();
export const subscriptionInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    inputs: outputInputsSchema,
    target: subscriptionTargetSchema,
    template: subscriptionTemplateSchema.nullable().optional(),
    script: subscriptionTemplateSchema.nullable().optional(),
  })
  .strict();
export type SubscriptionInput = z.infer<typeof subscriptionInputSchema>;

export const subscriptionStatusSchema = z
  .object({ status: z.enum(["active", "paused"]) })
  .strict();
export const subscriptionSummarySchema = subscriptionInputSchema
  .omit({ inputs: true })
  .extend({
    base_node_count: z.number().int().min(1).max(1000).nullable().default(null),
    base_generated_at: z.iso.datetime().nullable().default(null),
    source_count: z.number().int().nonnegative().optional(),
    link_count: z.number().int().min(1).max(50).optional(),
    default_link_status: z.enum(["active", "paused"]).default("active"),
    record: sourceRecordSchema.nullable().default(null),
    id: z.uuid(),
    status: z.enum(["active", "paused"]),
    revision: z.number().int().positive(),
    created_at: z.iso.datetime(),
    updated_at: z.iso.datetime(),
  });
export const subscriptionSchema = subscriptionSummarySchema.extend({
  inputs: outputInputsSchema,
});
export const subscriptionListFiltersSchema = z
  .object({
    q: z.string().trim().max(80).optional(),
    status: z.enum(["active", "paused"]).optional(),
    target: subscriptionTargetSchema.optional(),
  })
  .strict();
export type SubscriptionListFilters = z.infer<
  typeof subscriptionListFiltersSchema
>;

export const subscriptionsResponseSchema = z
  .object({
    items: z.array(subscriptionSummarySchema),
    total: z.number().int().nonnegative().optional(),
    next_cursor: z.uuid().nullable(),
  })
  .strict();
const configurationFields = {
 subscription_id:z.uuid(), revision:z.number().int().positive(),
 generated_at:z.iso.datetime(),
 omitted:z.array(z.object({source_id:z.uuid(),reason:z.string()}).strict()).max(50),
};
const yamlConfiguration = z.object({...configurationFields,target:z.literal("clash-meta"),format:z.literal("yaml"),yaml:z.string().max(1048576)}).strict();
const jsonConfiguration = z.object({...configurationFields,target:z.literal("sing-box"),format:z.literal("json"),json:z.string().max(1048576)}).strict();
const confConfiguration = z.object({...configurationFields,target:z.literal("surge"),format:z.literal("conf"),conf:z.string().max(1048576)}).strict();
export const subscriptionConfigurationSchema = z.discriminatedUnion("format",[
 yamlConfiguration.extend({redacted:z.literal(true),distribution_checked:z.literal(false)}),
 jsonConfiguration.extend({redacted:z.literal(true),distribution_checked:z.literal(false)}),
 confConfiguration.extend({redacted:z.literal(true),distribution_checked:z.literal(false)}),
]);
export const subscriptionFullConfigurationSchema = z.discriminatedUnion("format",[
 yamlConfiguration.extend({redacted:z.literal(false),distribution_checked:z.literal(true)}),
 jsonConfiguration.extend({redacted:z.literal(false),distribution_checked:z.literal(true)}),
 confConfiguration.extend({redacted:z.literal(false),distribution_checked:z.literal(true)}),
]);
export const subscriptionNodeChangesSchema=z.object({added:z.number().int().nonnegative(),removed:z.number().int().nonnegative(),renamed:z.number().int().nonnegative()}).strict();
export const subscriptionHistoryEntrySchema=z.object({id:z.uuid(),subscription_id:z.uuid(),actor_id:z.uuid().nullable(),action:z.enum(["created","updated","restored","baseline"]),revision:z.number().int().positive(),created_at:z.iso.datetime(),node_count:z.number().int().nonnegative().nullable(),restored_from:z.uuid().nullable(),node_changes:subscriptionNodeChangesSchema.nullable()}).strict();
export const subscriptionHistorySchema=z.object({items:z.array(subscriptionHistoryEntrySchema).max(50),next_cursor:z.string().nullable(),current_revision:z.number().int().positive(),current_configuration_revision:z.number().int().positive().nullable()}).strict();
export const subscriptionHistoryDetailSchema=subscriptionHistoryEntrySchema.extend({input:subscriptionInputSchema});
export const subscriptionDependencyIssueSchema = z.object({kind:z.enum(["source","template","script"]),id:z.uuid(),version:z.number().int().positive().nullable()}).strict();
export const subscriptionRestorePreviewSchema = z.object({
 subscription_id:z.uuid(),history_id:z.uuid(),current_revision:z.number().int().positive(),history_revision:z.number().int().positive(),
 dependency_issues:z.array(subscriptionDependencyIssueSchema).max(52).default([]),
 preview_token:z.string().max(4096).nullable(),expires_at:z.iso.datetime().nullable(),
 current:subscriptionInputSchema,historical:subscriptionInputSchema,
 changes:z.object({added:z.array(z.uuid()),removed:z.array(z.uuid()),changed:z.array(z.uuid()),order:z.boolean(),name:z.boolean(),target:z.boolean(),parameters:z.boolean(),template:z.boolean()}).strict(),
 validation:z.discriminatedUnion("status",[
 z.object({status:z.literal("valid"),node_count:z.number().int().nonnegative()}).strict(),
 z.object({status:z.literal("blocked"),code:z.enum(["subscription_required_source","subscription_inputs_unavailable","subscription_empty","invalid_recipe_template","dependency_unavailable"])}).strict()
 ]),distribution_checked:z.literal(false),generated_at:z.iso.datetime()
}).strict();
export const subscriptionRestoreRequestSchema=z.object({preview_token:z.string().min(1).max(4096)}).strict();
export const subscriptionRestoreResultSchema=z.object({subscription_id:z.uuid(),history_id:z.uuid(),revision:z.number().int().positive()}).strict();
export const subscriptionFailureCodeSchema=z.enum(["subscription_required_source","subscription_inputs_unavailable","subscription_empty","invalid_recipe_template","dependency_unavailable","revision_conflict"]);
export const subscriptionFailuresSchema=z.object({items:z.array(z.object({id:z.uuid(),actor_id:z.uuid(),action:z.enum(["subscription.update_failed","subscription.restore_failed"]),created_at:z.iso.datetime(),error_code:subscriptionFailureCodeSchema}).strict()).max(50),next_cursor:z.uuid().nullable()}).strict();
export const subscriptionSourceUpdatesSchema=z.object({items:z.array(z.object({
 id:z.uuid(),source_id:z.uuid(),source_name:z.string().max(80),trigger:z.enum(["scheduled","manual"]),state:z.enum(["succeeded","failed","cancelled"]),created_at:z.iso.datetime(),error_code:z.string().max(100).nullable(),
 changes:z.object({before:z.number().int().nonnegative(),after:z.number().int().nonnegative(),added:z.number().int().nonnegative(),removed:z.number().int().nonnegative(),renamed:z.number().int().nonnegative()}).strict().nullable()
}).strict()).max(50),next_cursor:z.string().max(240).nullable()}).strict();
export const subscriptionGenerationCodeSchema=z.enum(["usage_content_limit","usage_budget_exceeded","subscription_empty","subscription_required_source","subscription_render_failed","encrypted_data_unavailable","storage_unavailable","revision_conflict"]);
export const subscriptionGenerationsSchema=z.object({
 status:z.enum(["pending","paused","succeeded","failed"]),in_progress:z.boolean(),queued:z.boolean(),revision:z.number().int().positive(),
 checked_at:z.iso.datetime().nullable(),last_success_at:z.iso.datetime().nullable(),
 items:z.array(z.object({sequence:z.number().int().positive(),configuration_revision:z.number().int().positive(),status:z.enum(["succeeded","failed"]),node_count:z.number().int().nonnegative().nullable(),node_changes:subscriptionNodeChangesSchema.nullable(),error_code:subscriptionGenerationCodeSchema.nullable(),created_at:z.iso.datetime()}).strict()).max(50),next_cursor:z.string().nullable()
}).strict();
export const subscriptionGenerationRequestSchema=z.object({accepted:z.literal(true),request_id:z.uuid().optional(),requested_at:z.iso.datetime(),revision:z.number().int().positive()}).strict();
export const subscriptionOperations = [
 {id:"requestSubscriptionGeneration",method:"POST",path:"/api/v1/subscriptions/{id}/generation-requests",authentication:"session_or_key"},
 {id:"listSubscriptionGenerations",method:"GET",path:"/api/v1/subscriptions/{id}/generations",authentication:"session_or_key"},
  {id:"listSubscriptionSourceUpdates",method:"GET",path:"/api/v1/subscriptions/{id}/source-updates",authentication:"session_or_key"},
  {id:"listSubscriptionFailures",method:"GET",path:"/api/v1/subscriptions/{id}/failures",authentication:"session_or_key"},
  {id:"restoreSubscription",method:"POST",path:"/api/v1/subscriptions/{id}/history/{historyId}/restore",authentication:"session_or_key"},
  {id:"previewSubscriptionRestore",method:"POST",path:"/api/v1/subscriptions/{id}/history/{historyId}/restore-preview",authentication:"session_or_key"},
  {id:"listSubscriptionHistory",method:"GET",path:"/api/v1/subscriptions/{id}/history",authentication:"session_or_key"},
  {id:"getSubscriptionHistory",method:"GET",path:"/api/v1/subscriptions/{id}/history/{historyId}",authentication:"session_or_key"},
  {id:"getFullSubscriptionConfiguration",method:"POST",path:"/api/v1/subscriptions/{id}/configuration",authentication:"session_or_key"},
  {id:"previewSubscriptionConfiguration",method:"POST",path:"/api/v1/subscriptions/{id}/configuration-preview",authentication:"session_or_key"},
  ...subscriptionLinkOperations,
  {
    id: "cloneSubscription",
    method: "POST",
    path: "/api/v1/subscriptions/{id}/clone",
    authentication: "session_or_key",
  },
  {
    id: "deleteSubscription",
    method: "DELETE",
    path: "/api/v1/subscriptions/{id}",
    authentication: "session_or_key",
  },
  {
    id: "updateSubscriptionRecord",
    method: "PUT",
    path: "/api/v1/subscriptions/{id}/record",
    authentication: "session_or_key",
  },
  {
    id: "getSubscriptionLink",
    method: "GET",
    path: "/api/v1/subscriptions/{id}/link",
    authentication: "session_or_key",
  },
  {
    id: "downloadSubscription",
    method: "GET",
    path: "/api/v1/subscription-download/{token}",
    authentication: "subscription_link",
  },
  {
    id: "listSubscriptions",
    method: "GET",
    path: "/api/v1/subscriptions",
    authentication: "session_or_key",
  },
  {
    id: "getSubscription",
    method: "GET",
    path: "/api/v1/subscriptions/{id}",
    authentication: "session_or_key",
  },
  {
    id: "createSubscription",
    method: "POST",
    path: "/api/v1/subscriptions",
    authentication: "session_or_key",
  },
  { id: "previewBuiltinSubscription", method: "POST", path: "/api/v1/subscriptions/preview", authentication: "session_or_key" },
  {
    id: "updateSubscription",
    method: "PUT",
    path: "/api/v1/subscriptions/{id}",
    authentication: "session_or_key",
  },
  {
    id: "setSubscriptionStatus",
    method: "PUT",
    path: "/api/v1/subscriptions/{id}/status",
    authentication: "session_or_key",
  },
  {
    id: "rotateSubscriptionLink",
    method: "POST",
    path: "/api/v1/subscriptions/{id}/link/reset",
    authentication: "session_or_key",
  },
] as const;
export const subscriptionCloneSchema = z
  .object({ name: z.string().trim().min(1).max(80) })
  .strict();
export const subscriptionRequestSchemas = {
 requestSubscriptionGeneration:z.object({}).strict(),
  restoreSubscription:subscriptionRestoreRequestSchema,
  previewSubscriptionRestore:z.object({}).strict(),
  getFullSubscriptionConfiguration:z.object({}).strict(),
  previewSubscriptionConfiguration:z.object({}).strict(),
  cloneSubscription: subscriptionCloneSchema,
  ...subscriptionLinkRequests,
  updateSubscriptionRecord: subscriptionRecordSchema,
  createSubscription: subscriptionInputSchema,
  updateSubscription: subscriptionInputSchema,
  setSubscriptionStatus: subscriptionStatusSchema,
  rotateSubscriptionLink: z.object({}).strict(),
};
export const subscriptionLinkSchema = z
  .object({
    url: z.url(),
    revision: z.number().int().positive(),
    status: z.enum(["active", "paused"]),
  })
  .strict();
export const subscriptionResponseSchemas = {
 SubscriptionGenerationRequest:subscriptionGenerationRequestSchema,
 SubscriptionGenerations:subscriptionGenerationsSchema,
 SubscriptionSourceUpdates:subscriptionSourceUpdatesSchema,
  SubscriptionFailures:subscriptionFailuresSchema,
  SubscriptionRestoreResult:subscriptionRestoreResultSchema,
  SubscriptionRestorePreview:subscriptionRestorePreviewSchema,
  SubscriptionHistory:subscriptionHistorySchema,
  SubscriptionHistoryDetail:subscriptionHistoryDetailSchema,
  SubscriptionFullConfiguration:subscriptionFullConfigurationSchema,
  SubscriptionConfiguration:subscriptionConfigurationSchema,
  ...subscriptionLinkResponses,
  SubscriptionLink: subscriptionLinkSchema,
  Subscription: subscriptionSchema,
  Subscriptions: subscriptionsResponseSchema,
};
export const subscriptionResponseNames = {
 requestSubscriptionGeneration:"SubscriptionGenerationRequest",
 listSubscriptionGenerations:"SubscriptionGenerations",
 listSubscriptionSourceUpdates:"SubscriptionSourceUpdates",
  listSubscriptionFailures:"SubscriptionFailures",
  restoreSubscription:"SubscriptionRestoreResult",
  previewSubscriptionRestore:"SubscriptionRestorePreview",
  listSubscriptionHistory:"SubscriptionHistory",getSubscriptionHistory:"SubscriptionHistoryDetail",
  getFullSubscriptionConfiguration:"SubscriptionFullConfiguration",
  previewSubscriptionConfiguration:"SubscriptionConfiguration",
  previewBuiltinSubscription: "ConfigurationPreview",
  cloneSubscription: "Subscription",
  deleteSubscription: "Ok",
  ...subscriptionLinkResponseNames,
  updateSubscriptionRecord: "Ok",
  getSubscriptionLink: "SubscriptionLink",
  listSubscriptions: "Subscriptions",
  getSubscription: "Subscription",
  createSubscription: "Subscription",
  updateSubscription: "Ok",
  setSubscriptionStatus: "Ok",
  rotateSubscriptionLink: "Ok",
};
export const subscriptionOperationScopes = {
 requestSubscriptionGeneration:"subscriptions:write",
 listSubscriptionGenerations:"subscriptions:read",
 listSubscriptionSourceUpdates:"subscriptions:read",
  listSubscriptionFailures:"subscriptions:read",
  restoreSubscription:"subscriptions:write",
  previewSubscriptionRestore:"subscriptions:read",
  listSubscriptionHistory:"subscriptions:read",getSubscriptionHistory:"subscriptions:read",
  getFullSubscriptionConfiguration:"subscriptions:links",
  previewSubscriptionConfiguration:"subscriptions:read",
  previewBuiltinSubscription: "sources:read",
  cloneSubscription: "subscriptions:write",
  deleteSubscription: "subscriptions:write",
  ...subscriptionLinkScopes,
  updateSubscriptionRecord: "subscriptions:write",
  getSubscriptionLink: "subscriptions:links",
  listSubscriptions: "subscriptions:read",
  getSubscription: "subscriptions:read",
  createSubscription: "subscriptions:write",
  updateSubscription: "subscriptions:write",
  setSubscriptionStatus: "subscriptions:write",
  rotateSubscriptionLink: "subscriptions:links",
} as const;
