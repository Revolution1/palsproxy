import {
  recipePreviewInputSchema,
  recipePreviewSchema,
  builtinPreviewInputSchema,
  configurationPreviewSchema,
} from "@palsproxy/contracts";
import { compileStoredRecipe } from "./recipe-compiler.ts";
import {
  RecipeError,
  recipeContext,
  prepareRecipe,
  builtinRecipe,
  recipeDiagnostics,
} from "@palsproxy/subscriptions/recipe";
import { RecipeService } from "./recipes.ts";
import { SubscriptionOutput } from "./subscription-output.ts";
import { recipePreviewStore } from "../repositories/recipe-preview-store.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { AppError } from "./errors.ts";
export class RecipePreviewService {
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  async builtin(raw: unknown) {
    const parsed = builtinPreviewInputSchema.safeParse(raw);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "试运行输入无效。");
    if (this.p.kind === "key" && !this.p.scopes?.includes("sources:read"))
      throw new AppError("forbidden", 403, "试运行需要来源读取权限。");
    const prepared = await new SubscriptionOutput(this.env, this.p).prepare(
      parsed.data.inputs,
    );
    const plan = builtinRecipe(prepared.nodes);
    const response = configurationPreviewSchema.parse({
      state: "preview",
      nodes: recipeContext(prepared.nodes).nodes,
      groups: plan.groups,
      rules: plan.rules,
      settings: {},
      omitted: prepared.omitted,
      distribution_checked: false,
      diagnostics: recipeDiagnostics(prepared.nodes, prepared.nodes),
    });
    this.checkSize(response);
    await recipePreviewStore(this.env).assertCurrent(
      this.p,
      null,
      null,
      prepared.candidates,
      prepared.managed,
    );
    return response;
  }
  private checkSize(response: unknown) {
    if (new TextEncoder().encode(JSON.stringify(response)).byteLength > 262144)
      throw new AppError(
        "request_too_large",
        413,
        "试运行结果过大，请缩小输入。",
      );
  }
  async preview(id: string, version: number, raw: unknown) {
    const parsed = recipePreviewInputSchema.safeParse(raw);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "试运行输入无效。");
    if (this.p.kind === "key" && !this.p.scopes?.includes("sources:read"))
      throw new AppError("forbidden", 403, "试运行需要来源读取权限。");
    const recipe = await new RecipeService(this.env, this.p).read(id, version);
    if (recipe.bundle.payload.kind === "script" && !this.env.RECIPE_RUNNER)
      throw new AppError(
        "recipe_execution_unavailable",
        409,
        "脚本执行尚未开放。",
      );
    const script = parsed.data.script
      ? await new RecipeService(this.env, this.p).read(
          parsed.data.script.recipe_id,
          parsed.data.script.version,
        )
      : undefined;
    const prepared = await new SubscriptionOutput(this.env, this.p).prepare(
      parsed.data.inputs,
    );
    let compiled;
    try {
      compiled = await compileStoredRecipe(
        this.env,
        recipe.bundle.payload,
        prepared.nodes,
        script?.bundle.payload,
        parsed.data.params,
        parsed.data.script_params,
      );
    } catch (error) {
      if (error instanceof RecipeError && (recipe.kind === "script" || script))
        throw new AppError(
          error.code === "script_busy" ? "script_busy" : "recipe_script_failed",
          error.code === "script_busy" ? 503 : 400,
          "脚本试运行未完成。",
          error.code === "script_busy",
        );
      if (error instanceof RecipeError)
        throw new AppError(
          "invalid_recipe_template",
          400,
          "模板语义或节点引用无效。",
        );
      throw error;
    }
    const output = prepareRecipe(prepared.nodes, compiled.plan).nodes;
    const response = recipePreviewSchema.parse({
      recipe_id: id,
      version,
      state: "preview",
      nodes: recipeContext(output).nodes,
      groups: compiled.plan.groups,
      rules: compiled.plan.rules,
      settings: compiled.settings,
      omitted: prepared.omitted,
      distribution_checked: false,
      diagnostics: recipeDiagnostics(prepared.nodes, output),
    });
    this.checkSize(response);
    await recipePreviewStore(this.env).assertCurrent(
      this.p,
      id,
      version,
      prepared.candidates,
      prepared.managed,
      parsed.data.script,
    );
    return response;
  }
}
