import { z } from "zod";
import { recipeBundleSchema } from "./recipe-upload.ts";
const localized = z.object({ "zh-CN": z.string(), en: z.string() }).strict();
export const builtinRecipeSchema = z
  .object({
    slug: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
    version: z.number().int().positive(),
    name: localized,
    description: localized,
    bundle: recipeBundleSchema,
  })
  .strict();
export const builtinRecipeSummarySchema = builtinRecipeSchema
  .omit({ bundle: true })
  .extend({
    kind: z.enum(["template", "script"]),
    target: recipeBundleSchema.shape.target,
    sdk_version: recipeBundleSchema.shape.sdk_version,
  });
export const builtinRecipesSchema = z
  .object({ items: z.array(builtinRecipeSummarySchema) })
  .strict();
