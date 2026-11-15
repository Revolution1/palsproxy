import {sourceProtocolSchema} from "./protocols.ts";
import { z } from "zod";
import {
  sourceAliasSchema,
  outputInputsSchema,
  subscriptionTemplateSchema,
} from "./subscriptions.ts";
import { recipePlanSchema, recipeNodeRefSchema } from "./recipe.ts";
import { recipeSettingsSchema } from "./recipe-template.ts";
import { recipeParameterValuesSchema } from "./recipe-parameters.ts";
const previewNodeSchema = z
  .object({
    ref: recipeNodeRefSchema,
    name: z.string(),
    protocol: sourceProtocolSchema,
    source_alias: sourceAliasSchema.optional(),
  })
  .strict();
export const previewDiagnosticsSchema = z
  .object({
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
    script: subscriptionTemplateSchema.omit({ params: true }).optional(),
    params: recipeParameterValuesSchema.optional(),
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
    nodes: z
      .array(
        z
          .object({
            ref: recipeNodeRefSchema,
            name: z.string(),
            protocol: sourceProtocolSchema,
    source_alias: sourceAliasSchema.optional(),
          })
          .strict(),
      )
      .max(1000),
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
  .object({ inputs: outputInputsSchema })
  .strict();
export const configurationPreviewSchema = recipePreviewSchema.omit({
  recipe_id: true,
  version: true,
});
