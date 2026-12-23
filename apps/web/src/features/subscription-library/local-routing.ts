import {
  referencedServices, type RoutingRuleSets,
  recipeTemplateSchema,
  groupCompatibility,
  groupTestUrl,
  type CustomRouting,
  type StructuredPlan,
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
import { UpstreamIndex } from "@palsproxy/subscriptions/upstream";
import { previewSourceNodes } from "./node-preview.ts";

export type Group = CustomRouting["groups"][number];
export type Member = Group["members"][number];
export type Rule = Plan["rules"][number];
export type Policy = Rule["policy"];
export type Plan = StructuredPlan;

// The same check drives template review, partial reuse and the subscription draft.
export function planIssue(plan: Plan, target: SubscriptionInput["target"], nodes: Candidate[]) {
  const issue = groupCompatibility(target, plan.groups);
  if (issue) return "errors." + issue;
  if (target !== "sing-box" && target !== "surge") return;
  const customProbe = plan.groups.some(g => g.url && g.url !== groupTestUrl.options[0]);
  for (const g of plan.groups) {
    for (const m of g.members) {
      if (m.kind !== "nodes" || !m.preserve_group || !m.upstream_group) continue;
      const source = nodes.find(n => m.source_id ? n.source_id === m.source_id : n.source_alias === m.source_alias);
      const child = source?.upstream?.groups.get(m.upstream_group);
      if (target === "sing-box") {
        if (child?.balance) return "errors.sing_box_unsupported_load_balance";
        if (child?.fallback) return "errors.sing_box_unsupported_fallback";
      } else {
        if (child?.mihomoStrategy) return "errors.surge_unsupported_strategy";
        if (customProbe && child?.timed) return "errors.surge_conflicting_test_urls";
      }
    }
  }
  if (target === "sing-box" && plan.rules.some(r => r.type === "GEOIP"))
    return "errors.sing_box_unsupported_geoip";
}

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
  clientGroups?: CustomRouting["client_groups"],
): CustomRouting | undefined {
  const settings = clientGroups ? { client_groups: clientGroups } : {};
  if (!base || JSON.stringify(base.rules) !== JSON.stringify(plan.rules))
    return { ...plan, ...settings };
  // Turning a plain template back off needs no override. Keep any individual
  // preferences so that re-enabling the selector restores the user's choices.
  const plain = !clientGroups ||
    (clientGroups.enabled === false && Object.keys(clientGroups).length === 1);
  return plain && JSON.stringify(plan.groups) === JSON.stringify(base.groups)
    ? undefined
    : { groups: plan.groups, ...settings };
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

export function sourceRows(
  inputs: SubscriptionInput["inputs"],
  sources: (Source | undefined)[],
) {
  return inputs.map((item, index) => {
    const src = sources[index];
    return src?.id === item.source_id ? previewSourceNodes(item, src) : [];
  });
}
export function candidates(
  input: SubscriptionInput,
  sources: (Source | undefined)[],
  rows = sourceRows(input.inputs, sources),
) {
  return input.inputs.flatMap((item, index) => {
    const src = sources[index];
    if (!src) return [];
    const upstream = src.upstream_policies?.length
      ? new UpstreamIndex(src)
      : undefined;
    const nodes = new Map(src.nodes.map((n) => [n.id, n]));
    return rows[index]
      .filter((n) => n.reason === "included")
      .map((row) => {
        const n = nodes.get(row.id)!;
        return {
          ref: src.id + ":" + row.id,
          source_id: src.id,
          node_id: n.id,
          protocol: n.protocol,
          target: input.target,
          fixedSource: item.selector.mode === "fixed",
          upstream,
          source_alias: item.source_alias,
          source: src.name,
          name: row.name,
          originalName: row.originalName,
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
type Row = ReturnType<typeof candidates>[number];
type PolicyFields =
  "originalName" | "node_id" | "protocol" | "target" | "fixedSource" | "upstream";
export type Candidate = Omit<Row, PolicyFields> &
  Partial<Pick<Row, PolicyFields>>;
export function memberNodes(member: Member, nodes: Candidate[]) {
  const hits = nodes.filter(
    (node) =>
      node.compatible &&
      (member.kind === "node"
        ? node.ref === member.ref
        : member.kind === "nodes" && matchesTemplateMember(member, node)),
  );
  if (member.kind === "nodes" && member.preserve_group) {
    const group = hits[0]?.upstream?.groups.get(member.upstream_group!);
    if (!group || group.unsupported) return [];
  }
  return hits;
}
// Expand each group once per evaluation. Keep the first occurrence in member order.
export function resolveGroups(
  plan: Plan,
  nodes: Candidate[],
  missing?: Set<string>,
) {
  const resolved = new Map<string, Map<string, Candidate>>();
  const groups = new Map(plan.groups.map((g) => [g.id, g]));
  function expand(id: string) {
    const cached = resolved.get(id);
    if (cached) return cached;
    const hits = new Map<string, Candidate>();
    resolved.set(id, hits);
    for (const m of groups.get(id)?.members ?? []) {
      if (m.kind === "builtin") continue;
      if (m.kind === "group") {
        for (const node of expand(m.id).values()) hits.set(node.ref, node);
        continue;
      }
      const matches = memberNodes(m, nodes);
      const group = groups.get(id)!;
      if (!matches.length && !group.on_empty) missing?.add(group.name);
      for (const node of matches) hits.set(node.ref, node);
    }
    return hits;
  }
  for (const g of plan.groups) expand(g.id);
  return resolved;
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
  const groups = resolveGroups(plan, nodes, missing);
  const sourceUsage = new Map<string, Set<string>>();
  for (const group of plan.groups) {
    const hits = groups.get(group.id)!;
    for (const node of hits.values()) record(node.ref, group.name);
    if (!hits.size && group.on_empty) {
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
  for (const [ref, labels] of used) {
    const id = ref.split(":")[0];
    const all = sourceUsage.get(id) ?? new Set<string>();
    for (const label of labels) all.add(label);
    sourceUsage.set(id, all);
  }
  return { used, missing, restricted, groups, sourceUsage };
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
export function domainMatch(rules: Rule[], text: string, sets?: RoutingRuleSets) {
  const host = text.trim().toLowerCase().replace(/\.$/, "");
  return rules.findIndex(
    (r) => r.type === "RULE-SET" && sets
      ? referencedServices(r.value).some(k => sets[k].domains.some(s => host === s || host.endsWith("." + s)))
      : (r.type === "DOMAIN" || r.type === "DOMAIN-SUFFIX") &&
      (host === r.value.toLowerCase() ||
        (r.type === "DOMAIN-SUFFIX" &&
          host.endsWith("." + r.value.toLowerCase()))),
  );
}
