import { RecipeApplicationService } from "../services/recipe-application.ts";
import { activeRoutingRules, changeRoutingRules } from "../services/routing-rules.ts";
import { routingRulesInputSchema, recipeApplicationInputSchema } from "@palsproxy/contracts";
import {RecipeLifecycleService} from "../services/recipe-lifecycle.ts";
import { listBuiltinRecipes, builtinSnapshot, copyBuiltinRecipe } from "../services/recipe-builtins.ts";
import { RecipeSharingService } from "../services/recipe-sharing.ts";
import {recipeSharingInputSchema,recipeCopyInputSchema} from "@palsproxy/contracts";
import { RecipeCatalogService } from "../services/recipe-catalog.ts";
import {recipePreviewInputSchema} from "@palsproxy/contracts";
import {RecipePreviewService} from "../services/recipe-preview.ts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { recipeCreateSchema, recipeBundleSchema } from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import { RecipeService } from "../services/recipes.ts";
import { AppError } from "../services/errors.ts";
import { businessPrincipal } from "./business.ts";
import { id, body, revision, cursor } from "./input.ts";
export const recipeRoutes = new Hono<AppEnv>();
const limit = bodyLimit({
  maxSize: 524288,
  onError: () => {
    throw new AppError("request_too_large", 413, "上传请求过大。");
  },
});
recipeRoutes.get("/recipes", async (c) =>
  c.json(
    await new RecipeService(
      c.env,
      await businessPrincipal(c, "authenticated"),
    ).list(cursor(c), c.req.query("kind")),
  ),
);
recipeRoutes.get("/recipes/:id/versions",async c=>c.json(await new RecipeCatalogService(c.env,await businessPrincipal(c,"authenticated")).versions(id(c),c.req.query("cursor")??"")));
recipeRoutes.get("/recipes/:id/dependencies",async c=>c.json(await new RecipeCatalogService(c.env,await businessPrincipal(c,"authenticated")).dependencies(id(c),c.req.query("cursor")??"",c.req.query("version"))));
recipeRoutes.post("/recipes", limit, async (c) =>
  c.json(
    await new RecipeService(
      c.env,
      await businessPrincipal(c, "authenticated"),
    ).create(
      await body(c, recipeCreateSchema),
      c.req.header("Idempotency-Key"),
    ),
    201,
  ),
);
recipeRoutes.post("/recipes/:id/versions", limit, async (c) =>
  c.json(
    await new RecipeService(
      c.env,
      await businessPrincipal(c, "authenticated"),
    ).append(
      id(c),
      revision(c),
      await body(c, recipeBundleSchema),
      c.req.header("Idempotency-Key"),
    ),
    201,
  ),
);
recipeRoutes.get("/recipes/:id/versions/:version", async (c) => {
  const p = await businessPrincipal(c, "authenticated"),
    raw = c.req.param("version");
  if (!/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(Number(raw)))
    throw new AppError("invalid_input", 400, "版本号无效。");
  return c.json(await new RecipeService(c.env, p).read(id(c), Number(raw)));
});

recipeRoutes.post('/recipes/:id/versions/:version/preview',limit,async c=>{
 const p=await businessPrincipal(c,'authenticated'),raw=c.req.param('version');
 if(!/^[1-9][0-9]*$/.test(raw)||!Number.isSafeInteger(Number(raw)))throw new AppError('invalid_input',400,'版本号无效。');
 return c.json(await new RecipePreviewService(c.env,p).preview(id(c),Number(raw),await body(c,recipePreviewInputSchema)));
});

recipeRoutes.get('/recipes/:id/sharing',async c=>c.json(await new RecipeSharingService(c.env,await businessPrincipal(c,'authenticated')).policy(id(c))));
recipeRoutes.put('/recipes/:id/sharing',async c=>{await new RecipeSharingService(c.env,await businessPrincipal(c,'authenticated')).setPolicy(id(c),revision(c),await body(c,recipeSharingInputSchema));return c.json({ok:true});});
recipeRoutes.get('/recipe-shares',async c=>c.json(await new RecipeSharingService(c.env,await businessPrincipal(c,'authenticated')).list(cursor(c),c.req.query('kind'))));
recipeRoutes.get('/recipe-shares/:id',async c=>c.json(await new RecipeSharingService(c.env,await businessPrincipal(c,'authenticated')).read(id(c))));
recipeRoutes.post('/recipe-shares/:id/copies',async c=>c.json(await new RecipeSharingService(c.env,await businessPrincipal(c,'authenticated')).copy(id(c),revision(c),await body(c,recipeCopyInputSchema),c.req.header('Idempotency-Key')),201));

recipeRoutes.get("/routing-rules", async c => {
  const p = await businessPrincipal(c, "authenticated");
  return c.json(await activeRoutingRules(c.env, p.role !== "member"));
});
recipeRoutes.post("/admin/routing-rules/preview", limit, async c => c.json(
  await changeRoutingRules(c.env, await businessPrincipal(c, "authenticated"), revision(c), await body(c, routingRulesInputSchema), true),
));
recipeRoutes.put("/admin/routing-rules", limit, async c => c.json(
  await changeRoutingRules(c.env, await businessPrincipal(c, "authenticated"), revision(c), await body(c, routingRulesInputSchema), false),
));

recipeRoutes.get('/builtin-recipes',async c=>{await businessPrincipal(c,'authenticated');return c.json(listBuiltinRecipes(c.req.query('kind')));});
recipeRoutes.get('/builtin-recipes/:slug/versions/:version',async c=>{await businessPrincipal(c,'authenticated');const raw=c.req.param('version');if(!/^[1-9][0-9]*$/.test(raw)||!Number.isSafeInteger(Number(raw)))throw new AppError('invalid_input',400,'版本号无效。');return c.json(await builtinSnapshot(c.env,c.req.param('slug'),Number(raw),c.req.query('rules')==='active'));});
recipeRoutes.post('/builtin-recipes/:slug/copies',limit,async c=>c.json(await copyBuiltinRecipe(c.env,await businessPrincipal(c,'authenticated'),c.req.param('slug'),await body(c,recipeCopyInputSchema),c.req.header('Idempotency-Key'),c.req.query('rules')==='active'),201));

recipeRoutes.get('/recipes/:id/deletion',async c=>c.json(await new RecipeLifecycleService(c.env,await businessPrincipal(c,'authenticated')).preview(id(c))));
recipeRoutes.delete('/recipes/:id',async c=>c.json(await new RecipeLifecycleService(c.env,await businessPrincipal(c,'authenticated')).remove(id(c),revision(c),c.req.header('Idempotency-Key'))));

function deletionVersion(raw:string){if(!/^[1-9][0-9]*$/.test(raw)||!Number.isSafeInteger(Number(raw)))throw new AppError('invalid_input',400,'版本号无效。');return Number(raw);}
recipeRoutes.get('/recipes/:id/versions/:version/deletion',async c=>c.json(await new RecipeLifecycleService(c.env,await businessPrincipal(c,'authenticated')).preview(id(c),deletionVersion(c.req.param('version')))));
recipeRoutes.delete('/recipes/:id/versions/:version',async c=>c.json(await new RecipeLifecycleService(c.env,await businessPrincipal(c,'authenticated')).removeVersion(id(c),revision(c),deletionVersion(c.req.param('version')),c.req.header('Idempotency-Key'))));


recipeRoutes.get("/recipes/:id/versions/:version/application", async (c) => {
  const p = await businessPrincipal(c, "authenticated");
  return c.json(await new RecipeApplicationService(c.env, p).preview(
    id(c), deletionVersion(c.req.param("version")),
  ));
});
recipeRoutes.post("/recipes/:id/versions/:version/application", limit, async (c) => {
  const p = await businessPrincipal(c, "authenticated");
  const input = await body(c, recipeApplicationInputSchema);
  return c.json(await new RecipeApplicationService(c.env, p).apply(
    id(c), deletionVersion(c.req.param("version")), input.impact_token,
  ));
});
