import {
  recipeTemplateSchema,
  type CustomRouting,
  type RecipePlan,
  type SubscriptionInput,
  type SubscriptionTarget,
  type Source,
} from "@palsproxy/contracts";
import { parseTemplateSource } from "@palsproxy/subscriptions/template-source";
import { directRules } from "@palsproxy/subscriptions/recipe";
import {
  matchesTemplateMember,
  supportsNodeProtocol,
} from "@palsproxy/subscriptions/selection";
import { previewSourceNodes } from "./node-preview.ts";

export type Group = CustomRouting["groups"][number];
export type Member = Group["members"][number];
export type Rule = RecipePlan["rules"][number];
export type Policy = Rule["policy"];
export type Plan = Required<CustomRouting>;

export function readPlan(payload?: {
  kind: string;
  source: string;
  format?: "yaml" | "json";
}): Plan | undefined {
  if (payload?.kind !== "template" || !payload.format) return;
  try {
    const parsed = recipeTemplateSchema.safeParse(
      parseTemplateSource({ source: payload.source, format: payload.format }),
    );
    if (parsed.success)
      return { groups: parsed.data.groups, rules: parsed.data.rules };
  } catch {
    return;
  }
}
export function planFor(
  input: SubscriptionInput,
  base?: Plan,
): Plan | undefined {
  if (input.script || (input.template && !base)) return;
  const custom = input.routing?.custom;
  const rules = custom?.rules ?? base?.rules;
  return custom && rules ? { groups: custom.groups, rules } : base;
}
export function localChanges(
  plan: Plan,
  base?: Plan,
): CustomRouting | undefined {
  if (!base || JSON.stringify(base.rules) !== JSON.stringify(plan.rules))
    return plan;
  return JSON.stringify(plan.groups) === JSON.stringify(base.groups)
    ? undefined
    : { groups: plan.groups };
}
export function simplePlan(name: string, target: SubscriptionTarget): Plan {
  return {
    groups: [
      { id: "daily", name, type: "select", members: [{ kind: "nodes" }] },
    ],
    rules: [
      ...directRules(target),
      { type: "MATCH", policy: { kind: "group", id: "daily" } },
    ],
  };
}

export function candidates(
  input: SubscriptionInput,
  sources: (Source | undefined)[],
) {
  return input.inputs.flatMap((item, index) => {
    const src = sources[index];
    if (!src) return [];
    const nodes = new Map(src.nodes.map((n) => [n.id, n]));
    return previewSourceNodes(item, src)
      .filter((n) => n.reason === "included")
      .map((row) => {
        const n = nodes.get(row.id)!;
        return {
          ref: src.id + ":" + row.id,
          source_id: src.id,
          source_alias: item.source_alias,
          source: src.name,
          name: row.name,
          region: row.metadata?.region,
          tags: row.metadata?.tags,
          upstream_groups: n.upstream_groups,
          compatible: supportsNodeProtocol(
            input.target ?? "clash-meta",
            n.protocol,
          ),
        };
      });
  });
}
export type Candidate = ReturnType<typeof candidates>[number];
export function memberNodes(member: Member, nodes: Candidate[]) {
  return nodes.filter(
    (node) =>
      node.compatible &&
      (member.kind === "node"
        ? node.ref === member.ref
        : member.kind === "nodes" && matchesTemplateMember(member, node)),
  );
}
export function usage(plan: Plan, nodes: Candidate[]) {
  const used = new Map<string, Set<string>>();
  const missing = new Set<string>();
  const restricted = new Set<string>();
  function record(ref: string, name: string) {
    const labels = used.get(ref) ?? new Set<string>();
    labels.add(name);
    used.set(ref, labels);
  }
  for (const group of plan.groups) {
    let count = 0;
    for (const member of group.members) {
      if (member.kind === "group" || member.kind === "builtin") {
        count++;
        continue;
      }
      const hits = memberNodes(member, nodes);
      if (!hits.length && !group.on_empty) missing.add(group.name);
      for (const node of hits) record(node.ref, group.name);
      count += hits.length;
    }
    if (!count && group.on_empty) {
      const last = plan.rules.at(-1)?.policy;
      if (last?.kind === "group" && last.id === group.id)
        missing.add(group.name);
      else restricted.add(group.name);
    }
  }
  plan.rules.forEach(({ policy }, index) => {
    if (policy.kind !== "node") return;
    if (nodes.some((n) => n.ref === policy.ref && n.compatible))
      record(policy.ref, "#" + (index + 1));
    else missing.add("#" + (index + 1));
  });
  return { used, missing, restricted };
}
export function references(plan: Plan, id: string) {
  // Count a rule once even when several paths through nested groups reach this outlet.
  const parents = new Map<string, Set<Group>>();
  for (const group of plan.groups)
    for (const member of group.members) {
      if (member.kind !== "group") continue;
      const direct = parents.get(member.id) ?? new Set<Group>();
      direct.add(group);
      parents.set(member.id, direct);
    }
  const affected = new Set([id]);
  for (const current of affected)
    for (const group of parents.get(current) ?? []) affected.add(group.id);
  return {
    parents: [...(parents.get(id) ?? [])],
    rules: plan.rules.filter(
      (r) => r.policy.kind === "group" && affected.has(r.policy.id),
    ).length,
  };
}
export function canNest(groups: Group[], parent: string, child: string) {
  const seen = new Set<string>();
  function reaches(id: string): boolean {
    if (id === parent) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return !!groups
      .find((g) => g.id === id)
      ?.members.some((m) => m.kind === "group" && reaches(m.id));
  }
  return !reaches(child);
}
export function move<T>(items: T[], from: number, to: number) {
  const next = items.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
export function domainMatch(rules: Rule[], text: string) {
  const host = text.trim().toLowerCase().replace(/\.$/, "");
  return rules.findIndex(
    (r) =>
      (r.type === "DOMAIN" || r.type === "DOMAIN-SUFFIX") &&
      (host === r.value.toLowerCase() ||
        (r.type === "DOMAIN-SUFFIX" &&
          host.endsWith("." + r.value.toLowerCase()))),
  );
}
