import {
  recipePreviewInputSchema,
  validationIssues,
  recipePreviewSchema,
  builtinPreviewInputSchema,
  configurationPreviewSchema,
  type SubscriptionTarget,
  type OutputInputs,
  type RouteIssue,
} from "@palsproxy/contracts";
import { compileStoredRecipe } from "./recipe-compiler.ts";
import {
  RecipeError,
  recipeContext,
  recipeNodeRef,
  builtinRecipe,
  recipeDiagnostics,
} from "@palsproxy/subscriptions/recipe";
import { RecipeService } from "./recipes.ts";
import {
  compatibleSubscriptionNodes,
  SubscriptionOutput,
} from "./subscription-output.ts";
import { recipePreviewStore } from "../repositories/recipe-preview-store.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { AppError } from "./errors.ts";
import {
  prepareRoutedRecipe,
  renderRedactedSubscription,
} from "@palsproxy/subscriptions/output";
import { RenderError } from "@palsproxy/subscriptions/render";
import { clientCompatibilityError } from "./subscription-errors.ts";
export class RecipePreviewService {
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  private async prepare(inputs: OutputInputs, target: SubscriptionTarget) {
    const prepared = await new SubscriptionOutput(this.env, this.p).prepare(
      inputs,
    );
    const compatibility = compatibleSubscriptionNodes(
      inputs,
      prepared.nodes,
      target,
    );
    const context = new Map(
      recipeContext(prepared.nodes).nodes.map((node) => [node.ref, node]),
    );
    return {
      ...prepared,
      originalNodes: prepared.nodes,
      nodes: compatibility.nodes,
      incompatible: compatibility.incompatible.map((item) => ({
        ...context.get(recipeNodeRef(item))!,
        ...(item.unsupported_option
          ? { unsupported_option: item.unsupported_option }
          : {}),
      })),
      omitted: [
        ...prepared.omitted,
        ...Array.from(compatibility.skipped, (source_id) => ({
          source_id,
          reason: "incompatible_protocol",
        })),
      ],
    };
  }
  private validateRender(
    ...args: Parameters<typeof renderRedactedSubscription>
  ) {
    try {
      return renderRedactedSubscription(...args);
    } catch (error) {
      const compatibility = clientCompatibilityError(error);
      if (compatibility) throw compatibility;
      if (error instanceof RecipeError || error instanceof RenderError)
        throw new AppError(
          "subscription_render_failed",
          409,
          "当前客户端无法生成此配置。",
        );
      throw error;
    }
  }
  async builtin(raw: unknown) {
    const parsed = builtinPreviewInputSchema.safeParse(raw);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "试运行输入无效。");
    const { target } = parsed.data;
    const prepared = await this.prepare(parsed.data.inputs, target);
    const routeIssues: RouteIssue[] = [];
    const custom = parsed.data.routing?.custom;
    const compiled = custom
      ? await compileStoredRecipe(
          this.env,
          undefined,
          prepared.nodes,
          undefined,
          undefined,
          undefined,
          { sets: prepared.ruleBook.sets, custom, target, inputs: parsed.data.inputs },
        ).catch((error) => {
          if (error instanceof RecipeError)
            throw new AppError(
              "invalid_recipe_template",
              400,
              "请检查策略组和规则。",
              false,
              validationIssues([error]),
            );
          throw error;
        })
      : undefined;
    const fallbacks: string[] = [];
    const builtin =
      compiled?.plan ??
      builtinRecipe(
        prepared.nodes,
        prepared.originalNodes,
        routeIssues,
        prepared.purposeSources,
        target,
        parsed.data.routing, prepared.ruleBook.sets, fallbacks,
      );
    const redacted = this.validateRender(target, prepared.nodes, builtin, undefined, {
      dns: parsed.data.routing?.dns, appendNodeId: parsed.data.routing?.append_node_id,
    });
    const { plan, nodes: output } = prepareRoutedRecipe(
      prepared.nodes,
      builtin,
    );
    const response = configurationPreviewSchema.parse({
      state: "preview",
      rules_revision: prepared.ruleBook.revision,
      ...(!custom && { default_services: fallbacks }),
      ...(parsed.data.include_redacted_config && redacted.length <= 262144
        ? { redacted_config: redacted }
        : {}),
      target,
      incompatible: prepared.incompatible,
      nodes: recipeContext(output).nodes,
      groups: plan.groups,
      rules: plan.rules,
      settings: {},
      omitted: prepared.omitted,
      distribution_checked: false,
      diagnostics: {
        ...recipeDiagnostics(prepared.nodes, output),
        ...(routeIssues.length ? { upstream_routes: routeIssues } : {}),
      },
    });
    this.checkSize(response);
    await recipePreviewStore(this.env).assertCurrent(
      this.p,
      null,
      null,
      prepared.checkedSources,
      prepared.managed,
    );
    return response;
  }
  private checkSize(response: { redacted_config?: string }) {
    // Keep the useful diagnostics for large configurations.
    const tooLarge = () =>
      new TextEncoder().encode(JSON.stringify(response)).byteLength > 262144;
    if (!tooLarge()) return;
    delete response.redacted_config;
    if (tooLarge())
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
    const { target } = parsed.data;
    const prepared = await this.prepare(parsed.data.inputs, target);
    let compiled;
    try {
      compiled = await compileStoredRecipe(
        this.env,
        recipe.bundle.payload,
        prepared.nodes,
        script?.bundle.payload,
        parsed.data.params,
        parsed.data.script_params,
        { sets: prepared.ruleBook.sets, custom: parsed.data.custom, target, inputs: parsed.data.inputs },
      );
    } catch (error) {
      if (error instanceof RecipeError && (recipe.kind === "script" || script))
        throw new AppError(
          error.code === "script_busy" ? "script_busy" : "recipe_script_failed",
          error.code === "script_busy" ? 503 : 400,
          "脚本试运行未完成。",
          error.code === "script_busy",
          error.path.length ? validationIssues([error]) : undefined,
        );
      if (error instanceof RecipeError)
        throw new AppError(
          "invalid_recipe_template",
          400,
          "模板语义或节点引用无效。",
          false,
          error.path.length ? validationIssues([error]) : undefined,
        );
      throw error;
    }
    const redacted = this.validateRender(
      target,
      prepared.nodes,
      compiled.plan,
      compiled.settings,
      { dns: parsed.data.dns, appendNodeId: parsed.data.append_node_id },
    );
    const { nodes: output, plan } = prepareRoutedRecipe(
      prepared.nodes,
      compiled.plan,
    );
    const response = recipePreviewSchema.parse({
      recipe_id: id,
      version,
      state: "preview",
      ...(parsed.data.include_redacted_config && redacted.length <= 262144
        ? { redacted_config: redacted }
        : {}),
      target,
      incompatible: prepared.incompatible,
      nodes: recipeContext(output).nodes,
      groups: plan.groups,
      rules: plan.rules,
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
      prepared.checkedSources,
      prepared.managed,
      parsed.data.script,
    );
    return response;
  }
}
