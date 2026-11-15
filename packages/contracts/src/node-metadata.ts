import { z } from "zod";

export const nodeRegionSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/);
export const nodeTagsSchema = z
  .array(z.string().trim().min(1).max(32))
  .max(10)
  .refine((tags) => new Set(tags).size === tags.length);
/** Owner-provided labels, not measured exit geography. */
export const nodeMetadataSchema = z
  .object({
    region: nodeRegionSchema.nullable(),
    tags: nodeTagsSchema,
  })
  .strict();
export type NodeMetadata = z.infer<typeof nodeMetadataSchema>;
