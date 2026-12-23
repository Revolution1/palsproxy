export { addClientGroups } from "./client-groups.ts";
import { upstreamExpansion } from "./upstream.ts";
import { matchesTemplateMember } from "./selection.ts";
import {
  referencedServices, type StructuredPlan,
  recipeTemplateSchema,
  recipeDraftTemplateSchema,
  type RecipePlan,
  recipeSettingsSchema,
  type RecipeParameters,
  type OutputInputs,
} from "@palsproxy/contracts";
import {
  defaultRuleSets, prepareRecipe,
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
// Resolve in place, before restricted groups, source guards and target rendering.
// Each occurrence keeps its own policy. A missing set must never fall through.
export function expandBuiltinRules(
  rules: StructuredPlan["rules"], sets = defaultRuleSets,
): RecipePlan["rules"] {
  const result: RecipePlan["rules"] = [];
  for (const rule of rules) {
    if (rule.type !== "RULE-SET") result.push(rule);
    else if (rule.value === "gfwlist" || rule.value === "proxy-servers")
      result.push({ ...rule, value: rule.value });
    else {
      const keys = referencedServices(rule.value);
      if (!keys.length) throw new RecipeError("invalid_recipe_plan");
      for (const key of keys) {
        const set = sets[key];
        if (!set?.domains.length) throw new RecipeError("invalid_recipe_plan");
        for (const value of set.networks)
          result.push({ type: value.includes(":") ? "IP-CIDR6" : "IP-CIDR", value, policy: rule.policy });
        for (const value of set.domains)
          result.push({ type: "DOMAIN-SUFFIX", value, policy: rule.policy });
      }
    }
    if (result.length > 2000) throw new RecipeError("invalid_recipe_plan", ["rules"]);
  }
  return result;
}

/** Structured bindings only. No template interpolation, evaluation, providers or raw connections. */
export function compileTemplate(
  input: readonly RecipeInputNode[],
  raw: unknown,
  scriptDraft?: unknown,
  params: RecipeParameters = {},
  sources: OutputInputs = [],
  sets = defaultRuleSets,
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
  const present = new Set(input.map(n => n.source_id));
  const omitted = sources.filter(s => !s.required && !present.has(s.source_id));
  const regional: RecipePlan["groups"] = [];
  const availableRefs = new Set(input.map(recipeNodeRef));
  const groups = template.groups.flatMap(({ on_empty, ...group }, groupIndex) => {
    const members: RecipePlan["groups"][number]["members"] = [];
    const seen = new Set<string>();
    // Only skip omitted optional sources in node-only groups. Never redirect to
    // a builtin or an unrelated nested group when a required selector is empty.
    const optional = group.members.every(m => m.kind === "node" || m.kind === "nodes") ? omitted : [];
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
        if (!nodes.length && !member.preserve_group && optional.some(s =>
          (member.source_id || member.source_alias) &&
          (!member.source_id || member.source_id === s.source_id) &&
          (!member.source_alias || member.source_alias === s.source_alias))) continue;
        if (member.group_by_region && nodes.length) {
          // Rebuild from this delivery's admitted members, including newly added regions.
          const buckets = new Map<string, typeof nodes>();
          for (const node of nodes) {
            const code = regionHint(node).region ?? "unknown";
            if (!buckets.has(code)) buckets.set(code, []);
            buckets.get(code)!.push(node);
          }
          for (const code of [...buckets.keys()].sort()) {
            if (groupIds.size >= 100) throw new RecipeError("invalid_recipe_plan");
            const base = "region_" + code;
            let id = base;
            for (let i = 2; groupIds.has(id); i++) id = base + "_" + i;
            groupIds.add(id);
            regional.push({
              id, name: code, type: code === "unknown" ? "select" : "url-test",
              members: buckets.get(code)!.map(node => {
                const ref = recipeNodeRef(node);
                selected.add(ref);
                return { kind: "node", ref };
              }),
            });
            add({ kind: "group", id });
          }
          continue;
        }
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
      } else if (member.kind === "node" && !availableRefs.has(member.ref) &&
        (on_empty === "reject" || optional.some(s => member.ref.startsWith(s.source_id.toLowerCase() + ":")))) {
        continue;
      } else add(member);
    }
    if (!members.length && !on_empty && optional.length)
      throw new RecipeError("template_input_unavailable", ["groups", groupIndex, "members"]);
    if (!members.length && on_empty === "reject") {
      emptyRestricted.add(group.id);
      // Keep a named blocking option wherever a parent selector references this group.
      if (!nestedGroupIds.has(group.id)) return [];
      members.push({ kind: "builtin", name: "REJECT" });
    }
    return [{ ...group, members }];
  });
  // Surge uses one test URL across groups. Follow the first surviving timed
  // group without overriding any explicitly configured probes.
  const probe = groups.find(g => g.type !== "select")?.url;
  if (probe) {
    for (const group of regional)
      if (group.type === "url-test") group.url = probe;
  }
  const rules: RecipePlan["rules"] = expandBuiltinRules(template.rules, sets).map((rule, index) => {
    if (rule.policy.kind === "node") selected.add(rule.policy.ref);
    if (rule.policy.kind !== "group" || !emptyRestricted.has(rule.policy.id)) return rule;
    if (rule.type === "MATCH") throw new RecipeError("template_input_unavailable", ["rules", index, "policy"]);
    return { ...rule, policy: { kind: "builtin", name: "REJECT" } };
  });
  const draft = {
    sdk_version: "1",
    target: "clash-meta",
    nodes: [...selected].map((ref) => ({ ref })),
    groups: [...groups, ...regional, ...upstream.groups],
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
