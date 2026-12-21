import {
  isNodeListTarget,
  type ClientGroups,
  type RecipePlan,
  type SubscriptionTarget,
} from "@palsproxy/contracts";
import { prepareRoutedRecipe } from "./recipe-restrictions.ts";
import { RenderError } from "./render-error.ts";
import { recipeNodeRef, regionHint, type RecipeInputNode } from "./recipe.ts";

type Group = RecipePlan["groups"][number];
type Policy = Group["members"][number];
type Point = Extract<Policy, { kind: "node" }>;

// Expand the freshly compiled, validated plan only. Never use all selected
// sources as an alternative when a catch-all group is missing or empty.
export function addClientGroups(
  plan: RecipePlan,
  input: readonly RecipeInputNode[],
  target: SubscriptionTarget,
  options: ClientGroups = {},
) {
  const last = plan.rules.at(-1);
  if (
    options.enabled === false ||
    isNodeListTarget(target) ||
    last?.type !== "MATCH" ||
    last.policy.kind !== "group"
  )
    return;
  const groups = new Map(plan.groups.map((g) => [g.id, g]));
  const original = groups.get(last.policy.id);
  if (!original) return;

  const visited = new Set<string>();
  const points = new Map<string, Point>();
  function visit(g: Group) {
    if (visited.has(g.id)) return;
    visited.add(g.id);
    for (const m of g.members) {
      if (m.kind === "node") points.set(m.ref, m);
      if (m.kind === "group") visit(groups.get(m.id)!);
    }
  }
  visit(original);
  if (!points.size) return;
  const nodes = [...points.values()];
  const output = plan.groups.slice();
  const probe = plan.groups.find((g) => g.type !== "select")?.url;

  function create(
    id: string,
    name: string,
    type: Group["type"],
    members: Policy[],
    first = false,
  ) {
    if (groups.size >= 100) return;
    const base = id;
    for (let i = 2; groups.has(id); i++) id = base + "-" + i;
    const group: Group = {
      id,
      name,
      type,
      members,
      ...(type !== "select" && probe && { url: probe }),
    };
    groups.set(id, group);
    if (first) output.unshift(group);
    else output.push(group);
    return group;
  }

  // A manual outlet already exposes a selector. Keep its ID, member order and
  // first choice. Otherwise wrap only MATCH, leaving specific rules untouched.
  const selector =
    original.type === "select"
      ? original
      : create("default", "PalsProxy", "select", [last.policy], true);
  if (!selector) return;
  const choices = selector.members.slice();
  const seen = new Set(choices.map((m) => (m.kind === "group" ? m.id : "")));
  const direct = new Set(
    choices.flatMap((m) => (m.kind === "node" ? [m.ref] : [])),
  );
  function offer(group: Group | undefined) {
    if (
      !group ||
      group === selector ||
      seen.has(group.id) ||
      choices.length >= 1000
    )
      return;
    choices.push({ kind: "group", id: group.id });
    seen.add(group.id);
  }
  function timed(type: "url-test" | "fallback", id: string, label: string) {
    if (choices.length >= 1000 || nodes.length < 2) return;
    // An existing group with different priority or a separate purpose is not
    // interchangeable, even if it contains the same set of nodes.
    const existing = plan.groups.find(
      (g) =>
        visited.has(g.id) &&
        g.type === type &&
        g.members.length === nodes.length &&
        g.members.every((m, i) => m.kind === "node" && m.ref === nodes[i].ref),
    );
    offer(existing ?? create(id, label, type, nodes));
  }
  if (options.url_test !== false && original.type !== "url-test")
    timed("url-test", "auto", "Auto");
  if (
    options.fallback !== false &&
    original.type !== "fallback" &&
    target !== "sing-box"
  )
    timed("fallback", "backup", "Fallback");

  if (options.by_region) {
    const regions = new Map(
      input.map((n) => [recipeNodeRef(n), regionHint(n).region ?? "unknown"]),
    );
    const buckets = new Map<string, Point[]>();
    for (const node of nodes) {
      const code = regions.get(node.ref)!;
      if (!buckets.has(code)) buckets.set(code, []);
      buckets.get(code)!.push(node);
    }
    for (const code of [...buckets.keys()].sort()) {
      if (choices.length >= 1000) break;
      const members = buckets.get(code)!;
      const same = plan.groups.find(
        (g) =>
          visited.has(g.id) &&
          g.name === code &&
          g.members.length === members.length &&
          g.members.every(
            (m, i) => m.kind === "node" && m.ref === members[i].ref,
          ),
      );
      offer(same ?? create("region-" + code, code, "select", members));
    }
  }
  // Keep the whole manual list reachable even at the per-group member limit.
  const remaining = nodes.filter((m) => !direct.has(m.ref));
  if (choices.length + remaining.length <= 1000) choices.push(...remaining);
  else if (choices.length < 1000)
    offer(create("manual", "Manual", "select", remaining));

  output[output.indexOf(selector)] = { ...selector, members: choices };
  const rules = plan.rules.slice();
  if (selector !== original)
    rules[rules.length - 1] = {
      ...last,
      policy: { kind: "group", id: selector.id },
    };

  // A restricted destination can need filtered copies of several nested groups.
  // Keep the original plan if optional choices would exhaust that capacity.
  // Rendering still enforces restrictions on whichever plan is used.
  if (input.some((n) => n.blocked_hostnames?.length)) {
    try {
      prepareRoutedRecipe(input, { ...plan, groups: output, rules });
    } catch (error) {
      if (
        error instanceof RenderError &&
        error.code === "owner_route_constraints_too_large"
      )
        return;
      throw error;
    }
  }
  plan.groups = output;
  plan.rules = rules;
}
