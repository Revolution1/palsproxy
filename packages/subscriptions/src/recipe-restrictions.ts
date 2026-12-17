import { parseDestinationText, routeNetworkPrefix, type RecipePlan } from "@palsproxy/contracts";
import { builtinRecipe, prepareRecipe, recipeNodeRef, type RecipeInputNode } from "./recipe.ts";
import { RenderError } from "./render-error.ts";

type Group = RecipePlan["groups"][number];
type Policy = Group["members"][number];

type Rule = RecipePlan["rules"][number];
type Matcher = Pick<Exclude<Rule, { type: "MATCH" | "GEOIP" | "RULE-SET" }>, "type" | "value">;

// A matching suffix or network is a prefix of this key. The trailing "=" distinguishes
// a single hostname from the enclosing suffix, including when the hostname is its apex.
function rangeKey(rule: Matcher) {
  if (rule.type === "IP-CIDR" || rule.type === "IP-CIDR6") return routeNetworkPrefix(rule.value);
  const labels = rule.value.toLowerCase().split(".").reverse().join("/") + "/";
  return "domain:" + labels + (rule.type === "DOMAIN" ? "=" : "");
}

function ownerMatcher(text: string): Matcher {
  const target = parseDestinationText(text);
  if ("hostname" in target) return { type: "DOMAIN", value: target.hostname };
  if ("suffix" in target) return { type: "DOMAIN-SUFFIX", value: target.suffix };
  return { type: target.cidr.includes(":") ? "IP-CIDR6" : "IP-CIDR", value: target.cidr };
}

function ancestors<T>(key: string, entries: ReadonlyMap<string, T>): T[] {
  const matches: T[] = [];
  for (let i = key.length; i > 0; i--) {
    const match = entries.get(key.slice(0, i));
    if (match !== undefined) matches.push(match);
  }
  return matches;
}

/** Apply owner restrictions after personal code, before any client format is generated. */
export function prepareRoutedRecipe<T extends RecipeInputNode>(input: readonly T[], recipe?: unknown) {
  const prepared = prepareRecipe(input, recipe ?? builtinRecipe(input));
  const blocked = new Map<string, Set<string>>();
  const matchers = new Map<string, Matcher>();
  for (const node of prepared.nodes) {
    for (const host of node.blocked_hostnames ?? []) {
      const matcher = ownerMatcher(host);
      const key = rangeKey(matcher);
      matchers.set(key, matcher);
      const refs = blocked.get(key) ?? new Set<string>();
      refs.add(recipeNodeRef(node));
      blocked.set(key, refs);
    }
  }
  if (!blocked.size) return prepared;
  if (blocked.size + prepared.plan.rules.length > 2000)
    throw new RenderError("owner_route_constraints_too_large");

  const originalGroups = new Map(prepared.plan.groups.map((group) => [group.id, group]));
  const groups = [...prepared.plan.groups];
  const ids = new Set(originalGroups.keys());
  const alternatives = new Map<string, Policy>();
  const overrides: RecipePlan["rules"] = [];
  const reject = { kind: "builtin", name: "REJECT" } as const;
  let serial = 0;

  // A more specific personal rule inside a blocked range keeps its original policy,
  // filtered by all enclosing owner restrictions. Other traffic keeps the original plan.
  const originalRules = new Map<string, number>();
  for (const [index, rule] of prepared.plan.rules.entries()) {
    if (rule.type === "MATCH" || rule.type === "GEOIP" || rule.type === "RULE-SET") continue;
    const key = rangeKey(rule);
    if (!originalRules.has(key)) originalRules.set(key, index);
    if (!matchers.has(key) && ancestors(key, blocked).length) matchers.set(key, rule);
  }
  if (matchers.size + prepared.plan.rules.length > 2000)
    throw new RenderError("owner_route_constraints_too_large");
  for (const [key, matcher] of [...matchers].sort(([a], [b]) => b.length - a.length)) {
    const forbidden = new Set(ancestors(key, blocked).flatMap((refs) => [...refs]));
    const policies = new Map<string, Policy | null>();
    const restrict = (policy: Policy): Policy | null => {
      if (policy.kind === "node") return forbidden.has(policy.ref) ? null : policy;
      if (policy.kind === "builtin") return policy;
      if (policies.has(policy.id)) return policies.get(policy.id)!;
      const group = originalGroups.get(policy.id)!;
      const members = group.members.map(restrict)
        .filter((member): member is Policy => member !== null);
      let result: Policy | null = null;
      if (members.length === group.members.length &&
          members.every((member, index) => member === group.members[index])) {
        result = policy;
      } else if (members.length) {
        const key = JSON.stringify([policy.id, members]);
        result = alternatives.get(key) ?? null;
        if (!result) {
          if (groups.length >= 100)
            throw new RenderError("owner_route_constraints_too_large");
          let id;
          do { id = "restricted-" + ++serial; } while (ids.has(id));
          ids.add(id);
          groups.push({
            ...group,
            id,
            name: group.name.slice(0, 58) + " · " + id,
            members,
          });
          result = { kind: "group", id };
          alternatives.set(key, result);
        }
      }
      policies.set(policy.id, result);
      return result;
    };
    const first = Math.min(prepared.plan.rules.length - 1, ...ancestors(key, originalRules));
    const route = prepared.plan.rules[first];
    overrides.push({
      type: matcher.type,
      value: matcher.value,
      policy: restrict(route.policy) ?? reject,
    });
  }
  return {
    ...prepared,
    plan: { ...prepared.plan, groups, rules: [...overrides, ...prepared.plan.rules] },
  };
}
