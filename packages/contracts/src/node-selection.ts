import { sourceProtocolSchema } from "./protocols.ts";
import { z } from "zod";
import { nodeRegionSchema, nodeTagsSchema } from "./node-metadata.ts";

const excluded = z
  .array(z.uuid())
  .max(1000)
  .refine((ids) => new Set(ids).size === ids.length)
  .optional()
  .describe(
    "Exclude these node IDs after dynamic selection. New matching nodes remain eligible.",
  );
export const nodeSelectorSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("all"), excluded_node_ids: excluded }).strict(),
  z
    .object({
      mode: z.literal("fixed"),
      node_ids: z
        .array(z.uuid())
        .min(1)
        .max(500)
        .refine((ids) => new Set(ids).size === ids.length),
    })
    .strict(),
  z
    .object({
      mode: z.literal("rules"),
      excluded_node_ids: excluded,
      regions: z
        .array(nodeRegionSchema)
        .max(30)
        .refine((values) => new Set(values).size === values.length)
        .optional(),
      tags: nodeTagsSchema.optional(),
      name_contains: z.string().trim().max(80).default(""),
      protocols: z
        .array(sourceProtocolSchema)
        .max(sourceProtocolSchema.options.length)
        .refine((values) => new Set(values).size === values.length)
        .default([]),
    })
    .strict(),
]);

export type NodeSelector = z.infer<typeof nodeSelectorSchema>;
