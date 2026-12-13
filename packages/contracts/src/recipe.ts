import { z } from "zod";
import { blockedHostnamesSchema, sourcePurposesSchema, nodeTagsSchema, upstreamGroupsSchema, upstreamRoutesSchema } from "./node-metadata.ts";
import { safeNodeSchema } from "./sources.ts";
import { recipeParameterValuesSchema } from "./recipe-parameters.ts";
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
export const recipeNodeRefSchema = z
  .string()
  .regex(/^[0-9a-f-]{36}:[0-9a-f-]{36}$/);
const policy = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("node"), ref: recipeNodeRefSchema }).strict(),
  z.object({ kind: z.literal("group"), id }).strict(),
  z
    .object({ kind: z.literal("builtin"), name: z.enum(["DIRECT", "REJECT"]) })
    .strict(),
]);
const domain = z
  .string()
  .max(253)
  .regex(
    /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/,
  );
/** Drafts contain references only. No endpoint, credential, provider or raw YAML escape hatch. */
export const recipePlanSchema = z
  .object({
    sdk_version: z.literal("1"),
    target: z.literal("clash-meta"),
    nodes: z
      .array(
        z
          .object({
            ref: recipeNodeRefSchema,
            name: z
              .string()
              .trim()
              .min(1)
              .max(80)
              .regex(/^[^\u0000-\u001f\u007f]*$/)
              .optional(),
          })
          .strict(),
      )
      .min(1)
      .max(1000),
    groups: z
      .array(
        z
          .object({
            id,
            name: z
              .string()
              .trim()
              .min(1)
              .max(80)
              .regex(/^[^,\u0000-\u001f\u007f]*$/),
            type: z.enum(["select", "url-test", "fallback"]),
            members: z.array(policy).min(1).max(1000),
          })
          .strict(),
      )
      .min(1)
      .max(100),
    rules: z
      .array(
        z.discriminatedUnion("type", [
          z
            .object({
              type: z.enum(["DOMAIN", "DOMAIN-SUFFIX"]),
              value: domain,
              policy,
            })
            .strict(),
          z.object({ type: z.literal("GEOIP"), value: z.string().regex(/^[A-Z]{2}$/), policy }).strict(),
          z.object({ type: z.literal("IP-CIDR"), value: z.cidrv4(), policy }).strict(),
          z.object({ type: z.literal("IP-CIDR6"), value: z.cidrv6(), policy }).strict(),
          z.object({ type: z.literal("MATCH"), policy }).strict(),
        ]),
      )
      .min(1)
      .max(2000),
  })
  .strict();
export type RecipePlan = z.infer<typeof recipePlanSchema>;

export const recipePolicySchema=policy;

/** Public, credential-free input to the isolated script SDK. */
export const recipeContextSchema = z.object({
  sdkVersion: z.literal("1"),
  target: z.literal("clash-meta"),
  params: recipeParameterValuesSchema.optional(),
  nodes: z.array(z.object({ref: recipeNodeRefSchema, name: z.string(), region: z.string().regex(/^[A-Z]{2}$/).optional(), region_source: z.enum(["declared","agent","inferred","upstream"]).optional(), source_purposes: sourcePurposesSchema.optional(), upstream_groups: upstreamGroupsSchema.optional(), upstream_routes: upstreamRoutesSchema.optional(), tags: nodeTagsSchema.optional(), blocked_hostnames: blockedHostnamesSchema.optional(), source_alias: z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,47}$/).optional(), protocol: safeNodeSchema.shape.protocol}).strict()),
}).strict();
