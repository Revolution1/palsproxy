import { regionHint } from "./smart-routing.ts";
export { defaultRuleSets, inferRegion, regionHint, usesDefaultGroup } from "./smart-routing.ts";
import {
  type SmartRouting, type RoutingRuleSets,
  recipePlanSchema,
  recipeParameterValuesSchema,
  type RecipeParameters,
  type RecipePlan,
  type SubscriptionTarget,
} from "@palsproxy/contracts";
import { builtinRecipe, declaredSourcePurposes, recipeNodeRef, RecipeError } from "./official-routing.ts";
export { directRules, builtinRecipe, recipeNodeRef, RecipeError, type SourcePurposeDeclaration } from "./official-routing.ts";
import type { RenderNode } from "./render.ts";
/** Script planning needs only public metadata, never a synthetic connection. */
export type RecipeInputNode = Pick<
  RenderNode,
  "region" | "region_source" | "source_id" | "node_id" | "source_alias" | "upstream" | "upstream_groups" | "upstream_routes" | "source_purposes" | "tags" | "blocked_hostnames"
> & {
  node: Pick<RenderNode["node"], "name" | "protocol">;
};
/** Safe projection: never spread source records into a user script input. */
export function recipeContext(
  input: readonly RecipeInputNode[],
  params?: RecipeParameters,
) {
  const parsed =
    params === undefined
      ? undefined
      : recipeParameterValuesSchema.safeParse(params);
  if (parsed && !parsed.success)
    throw new RecipeError("invalid_recipe_parameters");
  return {
    sdkVersion: "1" as const,
    target: "clash-meta" as const,
    ...(parsed?.success ? { params: parsed.data } : {}),
    nodes: input.map((item) => ({
      ref: recipeNodeRef(item),
      name: item.node.name,
      ...regionHint(item),
      protocol: item.node.protocol,
      ...(item.source_purposes?.length ? { source_purposes: item.source_purposes } : {}),
      ...(item.upstream_groups?.length ? { upstream_groups: item.upstream_groups } : {}),
      ...(item.upstream_routes?.length ? { upstream_routes: item.upstream_routes } : {}),
      ...(item.tags?.length ? { tags: item.tags } : {}),
      ...(item.blocked_hostnames?.length ? { blocked_hostnames: item.blocked_hostnames } : {}),
      ...(item.source_alias ? { source_alias: item.source_alias } : {}),
    })),
  };
}
/** Compare only authorized candidate nodes with the processed result, never credentials. */
export function recipeDiagnostics(
  before: readonly RecipeInputNode[],
  after: readonly RecipeInputNode[],
) {
  const candidates = recipeContext(before).nodes;
  const output = new Map(
    recipeContext(after).nodes.map((node) => [node.ref, node]),
  );
  return {
    candidate_count: candidates.length,
    output_count: output.size,
    removed: candidates.filter((node) => !output.has(node.ref)),
    renamed: candidates.flatMap((node) => {
      const next = output.get(node.ref);
      return next && next.name !== node.name
        ? [{ ref: node.ref, before: node.name, after: next.name }]
        : [];
    }),
  };
}
/** Rebuild only when filtering can change an upstream destination policy. */
export function filteredBuiltinRecipe(nodes: readonly RecipeInputNode[], original: readonly RecipeInputNode[], sourcePurposes = declaredSourcePurposes(original), target: SubscriptionTarget = "clash-meta", routing?: SmartRouting, sets?: RoutingRuleSets) {
  if (sets || routing || sourcePurposes.length || nodes.length !== original.length && original.some((node) => node.upstream_routes?.length))
    return builtinRecipe(nodes, original, undefined, sourcePurposes, target, routing, sets);
}
/** Validate against the current authorized/admitted set, not the old preview set. */
export function prepareRecipe<T extends RecipeInputNode>(
  input: readonly T[],
  raw: unknown,
) {
  const parsed = recipePlanSchema.safeParse(raw);
  if (!parsed.success) throw new RecipeError("invalid_recipe_plan", parsed.error.issues[0]?.path);
  const plan = parsed.data,
    available = new Map(input.map((node) => [recipeNodeRef(node), node]));
  if (available.size !== input.length)
    throw new RecipeError("duplicate_node_reference");
  const selected = new Set<string>();
  const nodes = plan.nodes.map((item, index) => {
    if (selected.has(item.ref))
      throw new RecipeError("duplicate_node_reference");
    selected.add(item.ref);
    const node = available.get(item.ref);
    if (!node) throw new RecipeError("unknown_node_reference", ["nodes", index, "ref"]);
    return {
      ...node,
      node: { ...node.node, ...(item.name ? { name: item.name } : {}) },
    };
  });
  const groups = new Map(plan.groups.map((group) => [group.id, group]));
  if (groups.size !== plan.groups.length)
    throw new RecipeError("duplicate_group_reference");
  const check = (policy: RecipePlan["groups"][number]["members"][number]) => {
    if (policy.kind === "node" && !selected.has(policy.ref))
      throw new RecipeError("unknown_node_reference");
    if (policy.kind === "group" && !groups.has(policy.id))
      throw new RecipeError("unknown_group_reference");
  };
  const visited = new Set<string>(),
    visiting = new Set<string>();
  const visit = (id: string) => {
    if (visiting.has(id)) throw new RecipeError("cyclic_group_reference", ["groups"]);
    if (visited.has(id)) return;
    visiting.add(id);
    for (const policy of groups.get(id)!.members) {
      check(policy);
      if (policy.kind === "group") visit(policy.id);
    }
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of groups.keys()) visit(id);
  if (
    plan.rules.at(-1)?.type !== "MATCH" ||
    plan.rules.slice(0, -1).some((rule) => rule.type === "MATCH")
  )
    throw new RecipeError("invalid_rule_order", ["rules"]);
  plan.rules.forEach((rule) => check(rule.policy));
  return { plan, nodes };
}
