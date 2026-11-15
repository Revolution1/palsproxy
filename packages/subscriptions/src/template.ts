import {
  recipeTemplateSchema,
  recipeDraftTemplateSchema,
  type RecipePlan,
  recipeSettingsSchema,
  type RecipeParameters,
} from "@palsproxy/contracts";
import {
  prepareRecipe,
  recipeNodeRef,
  RecipeError,
  type RecipeInputNode,
} from "./recipe.ts";
import { renderMihomo, type RenderNode } from "./render.ts";
function bindSettings(
  base: unknown,
  bindings: Record<string, string | undefined> | undefined,
  params: RecipeParameters,
) {
  const settings = { ...recipeSettingsSchema.parse(base) };
  for (const [key, name] of Object.entries(bindings ?? {})) {
    if (!name || !Object.hasOwn(params, name))
      throw new RecipeError("template_parameter_unavailable");
    Object.assign(settings, { [key]: params[name] });
  }
  const parsed = recipeSettingsSchema.safeParse(settings);
  if (!parsed.success) throw new RecipeError("invalid_template_parameters");
  return parsed.data;
}
/** Structured bindings only. No template interpolation, evaluation, providers or raw connections. */
export function compileTemplate(
  input: readonly RecipeInputNode[],
  raw: unknown,
  scriptDraft?: unknown,
  params: RecipeParameters = {},
) {
  const draftTemplate = recipeDraftTemplateSchema.safeParse(raw);
  if (draftTemplate.success) {
    if (scriptDraft === undefined)
      throw new RecipeError("template_input_unavailable");
    const prepared = prepareRecipe(input, scriptDraft);
    return {
      plan: prepared.plan,
      settings: bindSettings(
        draftTemplate.data.base,
        draftTemplate.data.parameter_bindings,
        params,
      ),
    };
  }
  const parsed = recipeTemplateSchema.safeParse(raw);
  if (!parsed.success) throw new RecipeError("invalid_recipe_template");
  const template = parsed.data,
    selected = new Set<string>();
  const groups = template.groups.map((group) => {
    const members: RecipePlan["groups"][number]["members"] = [];
    const seen = new Set<string>();
    const add = (member: RecipePlan["groups"][number]["members"][number]) => {
      if (member.kind === "node") selected.add(member.ref);
      const key = JSON.stringify(member);
      if (!seen.has(key)) {
        seen.add(key);
        members.push(member);
      }
    };
    for (const member of group.members) {
      if (member.kind === "nodes") {
        const nodes = input.filter(
          (node) =>
            (!member.source_id || node.source_id === member.source_id) &&
            (!member.source_alias || node.source_alias === member.source_alias),
        );
        // A missing explicit source binding must not silently turn into a fallback group.
        if ((member.source_id || member.source_alias) && !nodes.length)
          throw new RecipeError("template_input_unavailable");
        for (const node of nodes)
          add({ kind: "node", ref: recipeNodeRef(node) });
      } else add(member);
    }
    return { ...group, members };
  });
  for (const rule of template.rules)
    if (rule.policy.kind === "node") selected.add(rule.policy.ref);
  const draft = {
    sdk_version: "1",
    target: "clash-meta",
    nodes: [...selected].map((ref) => ({ ref })),
    groups,
    rules: template.rules,
  };
  return {
    plan: prepareRecipe(input, draft).plan,
    settings: bindSettings(template.base, template.parameter_bindings, params),
  };
}
export function renderTemplateMihomo(
  input: readonly RenderNode[],
  raw: unknown,
) {
  const { plan, settings } = compileTemplate(input, raw);
  return renderMihomo(input, plan, settings);
}
