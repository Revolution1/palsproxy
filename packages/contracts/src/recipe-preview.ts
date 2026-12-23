import { routeDestinationSchema } from "./node-metadata.ts";
import { z } from "zod";
import {
  subscriptionTargetSchema,
  incompatibleOptionSchema,
  outputInputsSchema, subscriptionRoutingSchema, customRoutingSchema,
  subscriptionTemplateSchema,
} from "./subscriptions.ts";
import { recipeContextSchema, recipePlanSchema, recipeNodeRefSchema } from "./recipe.ts";
import { recipeSettingsSchema } from "./recipe-template.ts";
import { recipeParameterValuesSchema } from "./recipe-parameters.ts";
const previewNodeSchema = recipeContextSchema.shape.nodes.element;
const routeIssueReason = z.enum(["conflicting_purposes", "conflicting_source_purposes", "no_eligible_candidate"]);
const [exact, suffix, network] = routeDestinationSchema.options;
const routeIssueSchema = z.union([
  exact.extend({ reason: routeIssueReason }), suffix.extend({ reason: routeIssueReason }), network.extend({ reason: routeIssueReason }),
]);
export type RouteIssue = z.infer<typeof routeIssueSchema>;
export const previewDiagnosticsSchema = z
  .object({
    upstream_routes: z.array(routeIssueSchema).max(2000).optional(),
    candidate_count: z.number().int().min(0).max(1000),
    output_count: z.number().int().min(0).max(1000),
    removed: z.array(previewNodeSchema).max(1000),
    renamed: z
      .array(
        z
          .object({
            ref: recipeNodeRefSchema,
            before: z.string(),
            after: z.string(),
          })
          .strict(),
      )
      .max(1000),
  })
  .strict();
export const recipePreviewInputSchema = z
  .object({
    inputs: outputInputsSchema,
    target: subscriptionTargetSchema.default("clash-meta"),
    script: subscriptionTemplateSchema.omit({ params: true }).optional(),
    params: recipeParameterValuesSchema.optional(),
    custom: customRoutingSchema.optional(),
    dns: subscriptionRoutingSchema.shape.dns,
    append_node_id: subscriptionRoutingSchema.shape.append_node_id,
    include_redacted_config: z.boolean().optional(),
    script_params: recipeParameterValuesSchema.optional(),
  })
  .strict()
  .refine(
    (input) => input.script_params === undefined || input.script !== undefined,
    { path: ["script_params"], message: "script_binding_required" },
  );
export const recipePreviewSchema = z
  .object({
    recipe_id: z.uuid(),
    version: z.number().int().positive(),
    state: z.literal("preview"),
    redacted_config: z.string().max(262144).optional(),
    target: subscriptionTargetSchema,
    nodes: z.array(previewNodeSchema).max(1000),
    incompatible: z.array(previewNodeSchema.extend({ unsupported_option: incompatibleOptionSchema.optional() })).max(1000),
    groups: recipePlanSchema.shape.groups,
    rules: recipePlanSchema.shape.rules,
    settings: recipeSettingsSchema,
    omitted: z.array(
      z.object({ source_id: z.uuid(), reason: z.string() }).strict(),
    ),
    distribution_checked: z.literal(false),
    diagnostics: previewDiagnosticsSchema,
  })
  .strict();
export const builtinPreviewInputSchema = z
  .object({ inputs: outputInputsSchema, include_redacted_config: z.boolean().optional(), routing: subscriptionRoutingSchema.optional(), target: subscriptionTargetSchema.default("clash-meta") })
  .strict();
export const configurationPreviewSchema = recipePreviewSchema.omit({
  recipe_id: true,
  version: true,
}).extend({
  rules_revision: z.number().int().positive().optional(),
  default_services: z.array(z.string()).optional(),
});
