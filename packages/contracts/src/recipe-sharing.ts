import { z } from "zod";
import {
  recipeVersionSchema,
  recipeVersionContentSchema,
} from "./recipe-upload.ts";
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const recipeSharingInputSchema = z
  .object({ published_version: version.nullable() })
  .strict();
export const recipeSharingSchema = recipeSharingInputSchema.extend({
  recipe_id: z.uuid(),
  revision: version,
  updated_at: z.iso.datetime(),
});
export const recipeShareItemSchema = recipeVersionSchema.extend({
  share_revision: version,
  author: z.object({ id: z.uuid(), display_name: z.string() }).strict(),
});
export const recipeSharesSchema = z
  .object({
    items: z.array(recipeShareItemSchema).max(50),
    next_cursor: z.uuid().nullable(),
  })
  .strict();
export const recipeShareContentSchema = recipeVersionContentSchema.extend({
  share_revision: version,
  author: recipeShareItemSchema.shape.author,
});
export const recipeCopyInputSchema = z
  .object({ name: z.string().trim().min(1).max(80), version })
  .strict();
