
import { sourceProtocolSchema } from "./protocols.ts";
import { nodeRegionSchema, nodeTagSchema, upstreamGroupNameSchema } from "./node-metadata.ts";
import { z } from "zod";
import { recipeGroupSchema, validGroupOptions, recipePlanSchema, recipePolicySchema } from "./recipe.ts";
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
import { builtinRuleNames } from "./routing-rules.ts";
// Site references exist only in structured input. Executable plans and scripts
// still accept only concrete rules and the two existing client-side sets.
const [domain, set, ...rest] = recipePlanSchema.shape.rules.element.options;
const templateRules = z.array(z.discriminatedUnion("type", [
  domain, set.extend({ value: z.enum([...set.shape.value.options, ...builtinRuleNames]) }), ...rest,
])).min(1).max(2000);
export const recipeTemplateSchema = z
  .object({
    schema_version: z.literal(1),
    parameter_bindings: parameterBindings.optional(),
    base: recipeSettingsSchema.default({}),
    groups: z
      .array(
        recipeGroupSchema.omit({ members: true }).extend({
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
                    preserve_group: z.literal(true).optional(),
                    protocol: sourceProtocolSchema.optional(),
                    name_contains: z.string().trim().min(1).max(80).optional(),
                    tag: nodeTagSchema.optional(),
                    region: nodeRegionSchema.optional(),
                    group_by_region: z.literal(true).optional(),
                  })
                  .strict().refine(m => !m.preserve_group || Boolean(
                    m.upstream_group && (!!m.source_id !== !!m.source_alias) &&
                    !m.tag && !m.region && !m.group_by_region && !m.protocol && !m.name_contains
                  ), {message: "invalid_preserved_group"}),
              ]),
            )
            .min(1)
            .max(1000),
        }).refine(validGroupOptions, { message: "invalid_group_options" }).refine((group) => group.on_empty !== "reject" || group.members.every((member) =>
          member.kind === "node" ||
          (member.kind === "nodes" && !member.preserve_group && !!(member.protocol || member.name_contains || member.source_id || member.source_alias || member.upstream_group || member.tag || member.region))
        ), { path: ["members"], message: "restricted_group_requires_explicit_candidates" }),
      )
      .min(1)
      .max(100),
    rules: templateRules,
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
