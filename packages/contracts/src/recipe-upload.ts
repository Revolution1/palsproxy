import { z } from "zod";
import { recipeParameterDefinitionsSchema, recipeTextSchema } from "./recipe-parameters.ts";
const description = recipeTextSchema(z.string().trim().min(1).max(2000)).optional();
const source = z
  .string()
  .min(1)
  .max(65536)
  .refine(
    (value) =>
      value.trim().length > 0 &&
      new TextEncoder().encode(value).byteLength <= 65536,
  );
export const recipeBundleSchema = z
  .object({
    sdk_version: z.literal("1"),
    target: z.literal("clash-meta"),
    payload: z.discriminatedUnion("kind", [
      z
        .object({
          kind: z.literal("script"),
          language: z.literal("javascript"),
          description,
          parameterDefinitions: recipeParameterDefinitionsSchema.optional(),
          source,
        })
        .strict(),
      z
        .object({
          kind: z.literal("template"),
          format: z.enum(["yaml", "json"]),
          description,
          parameterDefinitions: recipeParameterDefinitionsSchema.optional(),
          source,
        })
        .strict()
        .refine(({ format, source }) => {
          // YAML syntax is checked once by the upload service, outside the SPA bootstrap.
          if (format === "yaml") return true;
          try {
            const value = JSON.parse(source);
            return value !== null && typeof value === "object" && !Array.isArray(value);
          } catch {
            return false;
          }
        }, { path: ["source"] }),
    ]),
  })
  .strict();
export const recipeCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    bundle: recipeBundleSchema,
  })
  .strict();
export const recipeVersionSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    kind: z.enum(["script", "template"]),
    version: z.number().int().positive(),
    created_at: z.iso.datetime(),
    state: z.literal("stored"),
    revision: z.number().int().positive().optional(),
  })
  .strict();
export const recipeVersionContentSchema = recipeVersionSchema.extend({
  latest_version: z.number().int().positive().optional(),
  previous_version: z.number().int().positive().nullable().optional(),
  next_version: z.number().int().positive().nullable().optional(),
  bundle: recipeBundleSchema,
});

export const recipeListItemSchema=recipeVersionSchema.extend({target:recipeBundleSchema.shape.target,sdk_version:recipeBundleSchema.shape.sdk_version,subscription_count:z.number().int().nonnegative().nullable()});
export const recipesResponseSchema = z
  .object({
    items: z.array(recipeListItemSchema),
    next_cursor: z.uuid().nullable(),
  })
  .strict();
export const recipeVersionsSchema=z.object({items:z.array(recipeListItemSchema).max(50),latest_version:z.number().int().positive(),next_cursor:z.string().regex(/^[1-9][0-9]*$/).nullable()}).strict();
export const recipeDependenciesSchema=z.object({items:z.array(z.object({id:z.uuid(),name:z.string(),status:z.enum(["active","paused"]),bindings:z.array(z.object({kind:z.enum(["template","script"]),version:z.number().int().positive()}).strict()).min(1).max(2)}).strict()).max(50),next_cursor:z.uuid().nullable()}).strict();
export const recipeApplicationPreviewSchema = z.object({
  subscriptions: z.array(z.object({
    id: z.uuid(), name: z.string(), status: z.enum(["active", "paused"]),
  }).strict()),
  impact_token: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
export const recipeApplicationInputSchema = recipeApplicationPreviewSchema.pick({ impact_token: true });

export const recipeOperations = [
  {id:"previewRecipeApplication",method:"GET",path:"/api/v1/recipes/{id}/versions/{version}/application",authentication:"session_or_key"},
  {id:"applyRecipeVersion",method:"POST",path:"/api/v1/recipes/{id}/versions/{version}/application",authentication:"session_or_key"},
 {id:'previewRecipeVersionDeletion',method:'GET',path:'/api/v1/recipes/{id}/versions/{version}/deletion',authentication:'session_or_key'},
 {id:'deleteRecipeVersion',method:'DELETE',path:'/api/v1/recipes/{id}/versions/{version}',authentication:'session_or_key'},
 {id:'previewRecipeDeletion',method:'GET',path:'/api/v1/recipes/{id}/deletion',authentication:'session_or_key'},
 {id:'deleteRecipe',method:'DELETE',path:'/api/v1/recipes/{id}',authentication:'session_or_key'},
 {id:'getRoutingRules',method:'GET',path:'/api/v1/routing-rules',authentication:'session_or_key'},
 {id:'previewRoutingRules',method:'POST',path:'/api/v1/admin/routing-rules/preview',authentication:'session_or_key'},
 {id:'updateRoutingRules',method:'PUT',path:'/api/v1/admin/routing-rules',authentication:'session_or_key'},
 {id:'listBuiltinRecipes',method:'GET',path:'/api/v1/builtin-recipes',authentication:'session_or_key'},
 {id:'getBuiltinRecipe',method:'GET',path:'/api/v1/builtin-recipes/{slug}/versions/{version}',authentication:'session_or_key'},
 {id:'copyBuiltinRecipe',method:'POST',path:'/api/v1/builtin-recipes/{slug}/copies',authentication:'session_or_key'},
 {id:'getRecipeSharing',method:'GET',path:'/api/v1/recipes/{id}/sharing',authentication:'session_or_key'},
 {id:'setRecipeSharing',method:'PUT',path:'/api/v1/recipes/{id}/sharing',authentication:'session_or_key'},
 {id:'listRecipeShares',method:'GET',path:'/api/v1/recipe-shares',authentication:'session_or_key'},
 {id:'getRecipeShare',method:'GET',path:'/api/v1/recipe-shares/{id}',authentication:'session_or_key'},
 {id:'copyRecipeShare',method:'POST',path:'/api/v1/recipe-shares/{id}/copies',authentication:'session_or_key'},
 {id:"listRecipeVersions",method:"GET",path:"/api/v1/recipes/{id}/versions",authentication:"session_or_key"},
 {id:"listRecipeDependencies",method:"GET",path:"/api/v1/recipes/{id}/dependencies",authentication:"session_or_key"},
 {id:"previewRecipeVersion",method:"POST",path:"/api/v1/recipes/{id}/versions/{version}/preview",authentication:"session_or_key"},
  {
    id: "listRecipes",
    method: "GET",
    path: "/api/v1/recipes",
    authentication: "session_or_key",
  },
  {
    id: "createRecipe",
    method: "POST",
    path: "/api/v1/recipes",
    authentication: "session_or_key",
  },
  {
    id: "appendRecipeVersion",
    method: "POST",
    path: "/api/v1/recipes/{id}/versions",
    authentication: "session_or_key",
  },
  {
    id: "getRecipeVersion",
    method: "GET",
    path: "/api/v1/recipes/{id}/versions/{version}",
    authentication: "session_or_key",
  },
] as const;
export const recipeResponseNames = {
 getRoutingRules:"RoutingRules",previewRoutingRules:"RoutingRules",updateRoutingRules:"RoutingRules",
 previewRecipeApplication:"RecipeApplicationPreview",applyRecipeVersion:"Ok",previewRecipeVersionDeletion:'RecipeDeletion',deleteRecipeVersion:'RecipeVersionDeleted',previewRecipeDeletion:'RecipeDeletion',deleteRecipe:'Ok',listBuiltinRecipes:'BuiltinRecipes',getBuiltinRecipe:'BuiltinRecipe',copyBuiltinRecipe:'RecipeVersion',getRecipeSharing:'RecipeSharing',setRecipeSharing:'Ok',listRecipeShares:'RecipeShares',getRecipeShare:'RecipeShareContent',copyRecipeShare:'RecipeVersion',
 listRecipeVersions:"RecipeVersions",listRecipeDependencies:"RecipeDependencies",
 previewRecipeVersion:"RecipePreview",
  listRecipes: "Recipes",
  createRecipe: "RecipeVersion",
  appendRecipeVersion: "RecipeVersion",
  getRecipeVersion: "RecipeVersionContent",
};
