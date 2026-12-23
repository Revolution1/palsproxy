import { parseTemplateSource } from "@palsproxy/subscriptions/template-source";
import { scriptExecutionStore } from "../repositories/script-executions.ts";
import { usageBudgetStore } from "../repositories/usage-budgets.ts";
import {
  groupCompatibility,
  recipeBundleSchema,
  recipeTemplateSchema,
  type RoutingRuleSets, type CustomRouting,
  type OutputInputs,
  type SubscriptionTarget,
  recipeDraftTemplateSchema,
  resolveRecipeParameters,
  type RecipeParameters,
  type z,
} from "@palsproxy/contracts";
import { addClientGroups, compileTemplate } from "@palsproxy/subscriptions/template";
import type { RenderNode } from "@palsproxy/subscriptions/render";
import type { Bindings } from "../types.ts";
import { groupErrors } from "./subscription-errors.ts";
import { AppError } from "./errors.ts";
import { RecipeError } from "@palsproxy/subscriptions/recipe";
function compileParameterizedTemplate(
  local: { target: SubscriptionTarget; custom?: CustomRouting } | undefined,
  ...args: Parameters<typeof compileTemplate>
) {
  try {
    const compiled = compileTemplate(...args);
    const target = local?.target;
    if (local?.custom) {
      addClientGroups(compiled.plan, args[0], local.target, local.custom.client_groups);
    }
    // Check nested upstream policies after expanding the current snapshot.
    const issue = groupCompatibility(target, compiled.plan.groups);
    if (issue) throw new AppError(issue, 400, groupErrors[issue]);
    return compiled;
  } catch (error) {
    if (
      error instanceof RecipeError &&
      [
        "template_parameter_unavailable",
        "invalid_template_parameters",
      ].includes(error.code)
    )
      throw new AppError(
        "invalid_recipe_parameters",
        400,
        "参数无法用于模板绑定。",
      );
    throw error;
  }
}
export async function compileStoredRecipe(
  env: Bindings,
  payload: z.infer<typeof recipeBundleSchema>["payload"] | undefined,
  nodes: readonly RenderNode[],
  script?: z.infer<typeof recipeBundleSchema>["payload"],
  params: RecipeParameters = {},
  scriptParams: RecipeParameters = {},
  local?: { sets: RoutingRuleSets; custom?: CustomRouting; target: SubscriptionTarget; inputs: OutputInputs },
): Promise<ReturnType<typeof compileTemplate>> {
  const custom = local?.custom;
  if (custom && (script || (payload && payload.kind !== "template"))) {
    throw new AppError(
      "invalid_recipe_template",
      400,
      "脚本不支持订阅内编排。",
    );
  }
  // Strip subscription-only notes before compiling or rendering any client output.
  const rules = custom?.rules?.map(({ comment, ...rule }) => rule);
  if (!payload) {
    if (!custom || !rules)
      throw new AppError("invalid_recipe_template", 400, "缺少分流规则。");
    return compileParameterizedTemplate(local, nodes, {
      schema_version: 1,
      groups: custom.groups,
      rules,
    }, undefined, params, local?.inputs, local?.sets);
  }
  let values: RecipeParameters;
  try {
    values = resolveRecipeParameters(
      payload.parameterDefinitions ?? {},
      params,
    );
  } catch {
    throw new AppError(
      "invalid_recipe_parameters",
      400,
      "参数不符合所选版本定义。",
    );
  }
  const template =
    payload.kind === "template" ? parseTemplateSource(payload) : undefined;
  if (custom) {
    const base = recipeTemplateSchema.safeParse(template);
    if (!base.success)
      throw new AppError(
        "invalid_recipe_template",
        400,
        "仅结构化模板支持订阅内编排。",
      );
    return compileParameterizedTemplate(
      local,
      nodes,
      {
        ...base.data,
        groups: custom.groups,
        rules: rules ?? base.data.rules,
      },
      undefined,
      values,
      local?.inputs, local?.sets,
    );
  }
  if (script) {
    if (
      script.kind !== "script" ||
      payload.kind !== "template" ||
      !recipeDraftTemplateSchema.safeParse(template).success
    )
      throw new AppError(
        "invalid_recipe_template",
        400,
        "组合处理需要脚本与草案绑定模板。",
      );
    const processed = await compileStoredRecipe(
      env,
      script,
      nodes,
      undefined,
      scriptParams,
    );
    return compileParameterizedTemplate(
      local,
      nodes,
      template,
      processed.plan,
      values,
    );
  }
  if (payload.kind === "template") {
    return compileParameterizedTemplate(
      local,
      nodes,
      template,
      undefined,
      values,
      local?.inputs, local?.sets,
    );
  }
  if (!env.RECIPE_RUNNER)
    throw new AppError(
      "recipe_execution_unavailable",
      409,
      "脚本执行尚未启用。",
    );
  await usageBudgetStore(env).admit("scripts");
  const executions = scriptExecutionStore(env);
  const executionId = await executions.start().catch(() => null);
  try {
    const result = {
      plan: await env.RECIPE_RUNNER(
        payload.source,
        nodes,
        payload.parameterDefinitions !== undefined || Object.keys(values).length
          ? values
          : undefined,
      ),
      settings: {},
    };
    if (executionId)
      await executions.finish(executionId, false).catch(() => undefined);
    return result;
  } catch (error) {
    if (executionId)
      await executions.finish(executionId, true).catch(() => undefined);
    if (error instanceof RecipeError && error.code === "script_busy")
      throw new AppError("script_busy", 503, "脚本执行器繁忙。", true);
    throw error;
  }
}
export type RecipeCompiler = {
  compile: (nodes: readonly RenderNode[], sets: RoutingRuleSets) => ReturnType<typeof compileStoredRecipe>;
  deterministic: boolean;
};
