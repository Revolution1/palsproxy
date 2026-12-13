import {sourceProtocolSchema} from "./protocols.ts";
import { z } from "zod";
import { nodeRegionSchema, nodeTagsSchema } from "./node-metadata.ts";

export const nodeSelectorSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("all") }).strict(),
  z
    .object({
      mode: z.literal("fixed"),
      node_ids: z
        .array(z.uuid())
        .min(1)
        .max(100)
        .refine((ids) => new Set(ids).size === ids.length),
    })
    .strict(),
  z
    .object({
      mode: z.literal("rules"),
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
