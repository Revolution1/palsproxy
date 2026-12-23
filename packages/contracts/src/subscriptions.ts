export * from "./subscription-quota.ts";
import { quotaAdjustmentSchema, quotaSummarySchema, subscriptionQuotaSchema } from "./subscription-quota.ts";
import { nodeRegionSchema } from "./node-metadata.ts";
import { z } from "zod";
import { recipeParameterValuesSchema } from "./recipe-parameters.ts";
import { sourceRecordSchema } from "./sources.ts";
import {
  subscriptionLinkOperations,
  subscriptionLinkRequests,
  subscriptionLinkResponses,
  subscriptionLinkResponseNames,
} from "./subscription-links.ts";
// Only full client profiles can be stored as the subscription's generation target.
export const subscriptionDefaultTargetSchema = z.enum(["clash-meta", "sing-box", "surge"]);
export const nodeListTargetSchema = z.enum([
  "stash", "egern", "surfboard", "loon", "shadowrocket", "quantumult-x", "v2ray", "uri", "json",
]);
export const subscriptionTargetSchema = z.enum([
  ...subscriptionDefaultTargetSchema.options, "auto", "surge-mac", ...nodeListTargetSchema.options,
]);
export type NodeListTarget = z.infer<typeof nodeListTargetSchema>;
export function isNodeListTarget(target: SubscriptionTarget): target is NodeListTarget | "auto" {
  return target !== "clash-meta" && target !== "sing-box" && target !== "surge" && target !== "surge-mac";
}
export function subscriptionFormat(target: SubscriptionTarget) {
  switch (target) {
    case "clash-meta": case "stash": case "egern": case "shadowrocket": return "yaml";
    case "sing-box": case "json": return "json";
    case "surge": case "surge-mac": return "conf";
    default: return "txt";
  }
}
export function subscriptionMime(format: ReturnType<typeof subscriptionFormat>) {
  return format === "yaml" ? "text/yaml" : format === "json" ? "application/json" : "text/plain";
}
export type SubscriptionTarget = z.infer<typeof subscriptionTargetSchema>;
export const outputAliasesSchema = z
  .record(z.uuid(), z.string().trim().min(1).max(80))
  .refine((aliases) => Object.keys(aliases).length <= 500);
import { nodeSelectorSchema } from "./node-selection.ts";
import { sourceAliasSchema, recipeTemplateSchema } from "./recipe-template.ts";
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
const originalServices = ["openai","claude","gemini","netflix","disney","youtube","sensitive","gaming"] as const;
import { exchangeServices as exchanges } from "./routing-rules.ts";
const originalRegions = ["US","JP","SG","GB","CA","AU","DE","FR","KR","TW","NL","IN","BR","HK","MO","CN","TH","VN","TR","RU"] as const;
export const officialRouting = {
  slug: "smart-routing", version: 4,
  originalServices, exchanges,
  services: [...originalServices, ...exchanges],
  originalRegions,
  regions: [...originalRegions, "MY", "AR", "ID", "PH", "NZ", "AE", "ZA", "MX", "ES", "IT", "CH", "SE"],
} as const;
export const smartRoutingSchema = z.object({
  openai: nodeRegionSchema.optional(), claude: nodeRegionSchema.optional(),
  gemini: nodeRegionSchema.optional(), sensitive: nodeRegionSchema.optional(),
  netflix: nodeRegionSchema.optional(), disney: nodeRegionSchema.optional(),
  youtube: nodeRegionSchema.optional(), gaming: nodeRegionSchema.optional(),
  binance: nodeRegionSchema.optional(), okx: nodeRegionSchema.optional(),
  bybit: nodeRegionSchema.optional(), bitget: nodeRegionSchema.optional(),
}).strict();
export type SmartRouting = z.infer<typeof smartRoutingSchema>;
// Groups are local to this subscription. Omitted rules inherit the pinned template.
// Notes belong to the subscription only. Templates and the executable plan stay strict.
const ruleNote = z.string().max(512).regex(/^[^\u0000-\u0009\u000b-\u001f\u007f]*$/).optional();
const [firstRule, ...otherRules] = recipeTemplateSchema.shape.rules.element.options;
export const customRuleSchema = z.discriminatedUnion("type", [
  firstRule.extend({ comment: ruleNote }),
  ...otherRules.map(variant => variant.extend({ comment: ruleNote })),
]);
export const clientGroupsSchema = z.strictObject({
  enabled: z.boolean().optional(),
  url_test: z.boolean().optional(),
  fallback: z.boolean().optional(),
  by_region: z.boolean().optional(),
}).meta({
  description: "Client selection for a custom MATCH group. Enabled by default with latency and failover options. Region choices are opt-in. Only uses admitted nodes in the final group. Existing strategies are preserved. No generated failover for sing-box.",
});
export type ClientGroups = z.infer<typeof clientGroupsSchema>;
export const customRoutingSchema = recipeTemplateSchema.pick({ groups: true }).extend({
  client_groups: clientGroupsSchema.optional(),
  rules: z.array(customRuleSchema).min(1).max(2000).optional(),
});
export type CustomRouting = z.infer<typeof customRoutingSchema>;
export type StructuredPlan = Required<Pick<CustomRouting, "groups" | "rules">>;
import {clientDnsSchema} from "./client-dns.ts";
export * from "./client-dns.ts";
export const subscriptionRoutingSchema = smartRoutingSchema.extend({
  dns: clientDnsSchema.optional(),
  custom: customRoutingSchema.optional(),
  append_node_id: z.boolean().optional().meta({
    description: "Append a stable eight-character ID to each exported node name. Defaults to false. Colliding names are always disambiguated.",
  }),
});
const subscriptionFields = z
  .object({
    name: z.string().trim().min(1).max(80),
    quota: subscriptionQuotaSchema.optional(),
    disclose_usage: z.boolean().optional(),
    expires_at: z.number().int().positive().max(253402300799).nullable().optional(),
    confirm_exhaustion: z.object({period:z.string(),charged:z.string().regex(/^\d+$/)}).strict().optional(),
    inputs: outputInputsSchema,
    routing: subscriptionRoutingSchema.optional(),
    target: subscriptionDefaultTargetSchema.optional(),
    template: subscriptionTemplateSchema.nullable().optional(),
    script: subscriptionTemplateSchema.nullable().optional(),
  })
  .strict();
export const subscriptionInputSchema = subscriptionFields.refine(
  input => !(input.template && input.script),
  { path: ["script"], message: "invalid_input" },
).refine(
  input => !input.routing?.custom || (!input.script && !!(input.template || input.routing.custom.rules)),
  { path: ["routing", "custom"], message: "invalid_input" },
).meta({
  description: "On creation, omitting routing selects dns recommended. Explicit routing without dns leaves DNS to the client. On update, omitting routing keeps current settings. One plan. routing.custom overrides groups and optionally rules of a pinned structured template. Without a template supply both. Scripts cannot use overrides. Clear overrides with routing: {}.",
  not: {
    required: ["template", "script"],
    properties: { template: { type: "object" }, script: { type: "object" } },
  },
});
export type SubscriptionInput = z.infer<typeof subscriptionInputSchema>;

export const subscriptionStatusSchema = z
  .object({ status: z.enum(["active", "paused"]) })
  .strict();
export const subscriptionSummarySchema = subscriptionFields
  .omit({ inputs: true, target: true, confirm_exhaustion:true })
  .extend({
    target: subscriptionDefaultTargetSchema,
    usage: quotaSummarySchema.optional().meta({readOnly:true}),
    has_custom_routing: z.boolean().optional(),
    base_node_count: z.number().int().min(1).max(1000).nullable().default(null),
    base_generated_at: z.iso.datetime().nullable().default(null),
    source_count: z.number().int().nonnegative().optional(),
    link_count: z.number().int().min(1).max(50).optional(),
    default_link_status: z.enum(["active", "paused"]).default("active"),
    default_link_requires_reset: z.boolean().default(false),
    record: sourceRecordSchema.nullable().default(null).meta({ readOnly: true }),
    id: z.uuid(),
    status: z.enum(["active", "paused"]),
    revision: z.number().int().positive(),
    created_at: z.iso.datetime(),
    updated_at: z.iso.datetime(),
  });
export const subscriptionSchema = subscriptionSummarySchema.extend({
  managed_usage: z.array(z.object({
    reference: z.string(),
    charged_up: z.string().optional(), charged_down:z.string().optional(),
    node: z.string().nullable(),
    up: z.string().regex(/^\d+$/),
    down: z.string().regex(/^\d+$/),
    sampled_at: z.string().nullable(),
    state: z.enum(["synced","pending","unconfirmed","removed","unavailable"]),
  })).optional().meta({readOnly:true}),
  inputs: outputInputsSchema,
});
export const subscriptionListFiltersSchema = z
  .object({
    q: z.string().trim().max(80).optional(),
    status: z.enum(["active", "paused"]).optional(),
    target: subscriptionDefaultTargetSchema.optional(),
  })
  .strict();
export type SubscriptionListFilters = z.infer<
  typeof subscriptionListFiltersSchema
>;

export const subscriptionsResponseSchema = z
  .object({
    items: z.array(subscriptionSummarySchema.extend({ source_ids: z.array(z.uuid()) })),
    total: z.number().int().nonnegative().optional(),
    next_cursor: z.uuid().nullable(),
  })
  .strict();
export const subscriptionConfigurationRequestSchema = z.object({
  target: subscriptionTargetSchema.optional(),
}).strict();

export const incompatibleOptionSchema = z.enum(["XHTTP", "ECH", "transport", "plugin", "cipher", "multiplex", "TLS", "port-hopping", "obfs", "value", "route-restrictions"]);
export const incompatibleNodesSchema = z.array(z.object({
  node_id: z.uuid(), source_id: z.uuid(), name: z.string(), protocol: z.string(),
  unsupported_option: incompatibleOptionSchema.optional(),
}).strict()).max(1000);
export type IncompatibleNodes = z.infer<typeof incompatibleNodesSchema>;

const configurationFields = {
 incompatible: incompatibleNodesSchema.optional(),
 subscription_id:z.uuid(), revision:z.number().int().positive(),
 generated_at:z.iso.datetime(),
 omitted:z.array(z.object({source_id:z.uuid(),reason:z.string()}).strict()).max(50),
};
const yamlConfiguration = z.object({...configurationFields,target:z.enum(["clash-meta","stash","egern","shadowrocket"]),format:z.literal("yaml"),yaml:z.string().max(1048576)}).strict();
const jsonConfiguration = z.object({...configurationFields,target:z.enum(["sing-box","json"]),format:z.literal("json"),json:z.string().max(1048576)}).strict();
const confConfiguration = z.object({...configurationFields,target:z.enum(["surge","surge-mac"]),format:z.literal("conf"),conf:z.string().max(1048576)}).strict();
const textConfiguration = z.object({...configurationFields,target:z.enum(["auto","surfboard","loon","quantumult-x","v2ray","uri"]),format:z.literal("txt"),text:z.string().max(1048576)}).strict();
const configurationRoutingSchema = z.object({ nodes: z.number().int().nonnegative(), groups: z.number().int().nonnegative(), specific_rules: z.number().int().nonnegative() }).strict();
export const subscriptionConfigurationSchema = z.discriminatedUnion("format",[
 yamlConfiguration.extend({routing:configurationRoutingSchema,redacted:z.literal(true),distribution_checked:z.literal(false)}),
 jsonConfiguration.extend({routing:configurationRoutingSchema,redacted:z.literal(true),distribution_checked:z.literal(false)}),
 textConfiguration.extend({routing:configurationRoutingSchema,redacted:z.literal(true),distribution_checked:z.literal(false)}),
 confConfiguration.extend({routing:configurationRoutingSchema,redacted:z.literal(true),distribution_checked:z.literal(false)}),
]);
export const subscriptionFullConfigurationSchema = z.discriminatedUnion("format",[
 yamlConfiguration.extend({redacted:z.literal(false),distribution_checked:z.literal(true)}),
 jsonConfiguration.extend({redacted:z.literal(false),distribution_checked:z.literal(true)}),
 textConfiguration.extend({redacted:z.literal(false),distribution_checked:z.literal(true)}),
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
 z.object({status:z.literal("blocked"),code:z.enum(["quota_ineligible","subscription_required_source","subscription_inputs_unavailable","subscription_empty","invalid_recipe_template","dependency_unavailable"])}).strict()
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
    id: "adjustSubscriptionQuota",
    method: "POST",
    path: "/api/v1/subscriptions/{id}/quota-adjustments",
    authentication: "session_or_key",
  },
  {
    id: "resetSubscriptionCredentials",
    method: "POST",
    path: "/api/v1/subscriptions/{id}/credentials/reset",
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
  getFullSubscriptionConfiguration:subscriptionConfigurationRequestSchema,
  previewSubscriptionConfiguration:subscriptionConfigurationRequestSchema,
  cloneSubscription: subscriptionCloneSchema,
  ...subscriptionLinkRequests,
  createSubscription: subscriptionInputSchema,
  updateSubscription: subscriptionInputSchema,
  setSubscriptionStatus: subscriptionStatusSchema,
  adjustSubscriptionQuota: quotaAdjustmentSchema,
  resetSubscriptionCredentials: z.object({}).strict(),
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
  getSubscriptionLink: "SubscriptionLink",
  listSubscriptions: "Subscriptions",
  getSubscription: "Subscription",
  createSubscription: "Subscription",
  updateSubscription: "Ok",
  setSubscriptionStatus: "Ok",
  adjustSubscriptionQuota: "Ok",
  resetSubscriptionCredentials: "Ok",
};

/** A subscription name is a label, never a filesystem path. */
export function subscriptionFilename(name: string, format?: ReturnType<typeof subscriptionFormat>) {
  const label = name.replace(/[\p{Cs}\p{Cc}\u202a-\u202e\u2066-\u2069<>:"/\\|?*]+/gu, " ")
    .replace(/'{2,}/g, "’").trim().replace(/^[. ]+|[. ]+$/g, "") || "PalsProxy";
  const stem = label.replace(/\.(yaml|yml|json|conf|txt)$/i, "").trimEnd() || "PalsProxy";
  return format ? stem + "." + format : stem;
}


export function configurationText(data: z.infer<typeof subscriptionConfigurationSchema> | z.infer<typeof subscriptionFullConfigurationSchema>) {
  switch (data.format) {
    case "yaml": return data.yaml;
    case "json": return data.json;
    case "conf": return data.conf;
    case "txt": return data.text;
  }
}
