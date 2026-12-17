import { upstreamExpansion } from "./upstream.ts";
import { matchesTemplateMember } from "./selection.ts";
import {
  recipeTemplateSchema,
  recipeDraftTemplateSchema,
  type RecipePlan,
  recipeSettingsSchema,
  type RecipeParameters,
} from "@palsproxy/contracts";
import {
  prepareRecipe,
  regionHint,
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
  if (!parsed.success) throw new RecipeError("invalid_recipe_template", parsed.error.issues[0]?.path);
  const template = parsed.data,
    selected = new Set<string>();
  const groupIds = new Set(template.groups.map((group) => group.id));
  if (groupIds.size !== template.groups.length)
    throw new RecipeError("duplicate_group_reference");
  const nestedGroupIds = new Set(template.groups.flatMap((group) =>
    group.members.flatMap((member) => member.kind === "group" ? [member.id] : [])));
  const upstream = upstreamExpansion(input, groupIds, selected);
  const emptyRestricted = new Set<string>();
  const groups = template.groups.flatMap(({ on_empty, ...group }, groupIndex) => {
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
    for (const [memberIndex, member] of group.members.entries()) {
      if (member.kind === "nodes") {
        const nodes = input.filter(node => matchesTemplateMember(member, member.region ?
          { ...node, region: regionHint(node).region } : node));
        // A missing explicit source binding must not silently turn into a fallback group.
        if (!on_empty && (member.source_id || member.source_alias || member.name_contains || member.protocol || member.upstream_group || member.tag || member.region) && !nodes.length)
          throw new RecipeError("template_input_unavailable", ["groups", groupIndex, "members", memberIndex]);
        if (member.preserve_group) {
          const first = nodes[0], path = ["groups", groupIndex, "members", memberIndex];
          if (!first?.upstream || !member.upstream_group) throw new RecipeError("template_input_unavailable", path);
          add({kind:"group", id:upstream.expand(first.source_id, first.upstream, member.upstream_group, path)});
          continue;
        }
        for (const node of nodes)
          add({ kind: "node", ref: recipeNodeRef(node) });
      } else if (on_empty === "reject" && member.kind === "node" &&
        !input.some((node) => recipeNodeRef(node) === member.ref)) {
        continue;
      } else add(member);
    }
    if (!members.length && on_empty === "reject") {
      emptyRestricted.add(group.id);
      // Keep a named blocking option wherever a parent selector references this group.
      if (!nestedGroupIds.has(group.id)) return [];
      members.push({ kind: "builtin", name: "REJECT" });
    }
    return [{ ...group, members }];
  });
  const rules: RecipePlan["rules"] = template.rules.map((rule, index) => {
    if (rule.policy.kind === "node") selected.add(rule.policy.ref);
    if (rule.policy.kind !== "group" || !emptyRestricted.has(rule.policy.id)) return rule;
    if (rule.type === "MATCH") throw new RecipeError("template_input_unavailable", ["rules", index, "policy"]);
    return { ...rule, policy: { kind: "builtin", name: "REJECT" } };
  });
  const draft = {
    sdk_version: "1",
    target: "clash-meta",
    nodes: [...selected].map((ref) => ({ ref })),
    groups: [...groups, ...upstream.groups],
    rules,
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
