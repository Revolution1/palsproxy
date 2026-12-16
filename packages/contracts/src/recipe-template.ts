
import { nodeRegionSchema, nodeTagSchema, upstreamGroupNameSchema } from "./node-metadata.ts";
import { z } from "zod";
import { recipePlanSchema, recipePolicySchema } from "./recipe.ts";
export const sourceAliasSchema = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,47}$/);
const parameter = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,47}$/);
const parameterBindings = z
  .object({
    "mixed-port": parameter.optional(),
    "allow-lan": parameter.optional(),
    "log-level": parameter.optional(),
  })
  .strict();
export const recipeSettingsSchema = z
  .object({
    "mixed-port": z.number().int().min(1).max(65535).optional(),
    "allow-lan": z.boolean().optional(),
    "log-level": z
      .enum(["silent", "error", "warning", "info", "debug"])
      .optional(),
  })
  .strict();
export const recipeTemplateSchema = z
  .object({
    schema_version: z.literal(1),
    parameter_bindings: parameterBindings.optional(),
    base: recipeSettingsSchema.default({}),
    groups: z
      .array(
        recipePlanSchema.shape.groups.element.omit({ members: true }).extend({
          on_empty: z.literal("reject").optional(),
          members: z
            .array(
              z.union([
                recipePolicySchema,
                z
                  .object({
                    kind: z.literal("nodes"),
                    source_id: z.uuid().optional(),
                    source_alias: sourceAliasSchema.optional(),
                    upstream_group: upstreamGroupNameSchema.optional(),
                    tag: nodeTagSchema.optional(),
                    region: nodeRegionSchema.optional(),
                  })
                  .strict(),
              ]),
            )
            .min(1)
            .max(1000),
        }).refine((group) => group.on_empty !== "reject" || group.members.every((member) =>
          member.kind === "node" ||
          (member.kind === "nodes" && !!(member.source_id || member.source_alias || member.upstream_group || member.tag || member.region))
        ), { path: ["members"], message: "restricted_group_requires_explicit_candidates" }),
      )
      .min(1)
      .max(100),
    rules: recipePlanSchema.shape.rules,
  })
  .strict();

/** Explicit slots consume a validated script draft, never raw connection data. */
export const recipeDraftTemplateSchema = z
  .object({
    schema_version: z.literal(2),
    parameter_bindings: parameterBindings.optional(),
    base: recipeSettingsSchema.default({}),
    bindings: z
      .object({
        nodes: z.literal("script.nodes"),
        groups: z.literal("script.groups"),
        rules: z.literal("script.rules"),
      })
      .strict(),
  })
  .strict();
