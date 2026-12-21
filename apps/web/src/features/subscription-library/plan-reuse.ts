import type { OutputInputs, SubscriptionTarget } from "@palsproxy/contracts";
import {
  simplePlan,
  type Plan,
  type Candidate,
  type Group,
  type Member,
  type Policy,
} from "./local-routing.ts";

export const presets = ["smart", "simple", "region", "backup"] as const;
export type Preset = (typeof presets)[number];

export function regionPlan(target: SubscriptionTarget, name: string) {
  const plan = simplePlan(name, target);
  plan.groups[0].members = [{ kind: "nodes", group_by_region: true }];
  return plan;
}

// Adding individual groups to an existing policy must not add another default outlet.
export function regionalOptions(
  nodes: Candidate[],
  name: string,
  unknown: string,
  target: SubscriptionTarget,
) {
  const plan = simplePlan(name, target);
  const selected = nodes.filter((n) => n.compatible);
  const regions = [
    ...new Set(selected.flatMap((n) => (n.region ? [n.region] : []))),
  ].sort();
  const groups: Group[] = regions.map((region) => ({
    id: "region_" + region,
    on_empty: "reject",
    name: region,
    type: "url-test",
    members: [{ kind: "nodes", region }],
  }));
  const rest = selected.filter((n) => !n.region);
  if (rest.length)
    groups.push({
      id: "other",
      on_empty: "reject",
      name: unknown,
      type: "select",
      members: rest.map((n) => ({ kind: "node", ref: n.ref })),
    });
  plan.groups[0].members = groups.map((g) => ({ kind: "group", id: g.id }));
  plan.groups.push(...groups);
  return plan;
}

export function withDependencies(from: Plan, chosen: string[]) {
  const ids = new Set(chosen);
  const byId = new Map(from.groups.map((g) => [g.id, g]));
  for (const id of ids)
    for (const member of byId.get(id)?.members ?? [])
      if (member.kind === "group") ids.add(member.id);
  return from.groups.filter((g) => ids.has(g.id));
}

export function appendGroups(plan: Plan, from: Plan, chosen: string[]) {
  const groups = withDependencies(from, chosen);
  const names = new Set(plan.groups.map((g) => g.name));
  const remap = new Map(groups.map(({ id }) => [id, crypto.randomUUID()]));
  const added = groups.map((g) => {
    let name = g.name;
    for (let i = 2; names.has(name); i++)
      name = g.name.slice(0, 74) + " (" + i + ")";
    names.add(name);
    return {
      ...g,
      name,
      id: remap.get(g.id)!,
      members: g.members.map((m) =>
        m.kind === "group" ? { ...m, id: remap.get(m.id)! } : m,
      ),
    };
  });
  return { ...plan, groups: [...plan.groups, ...added] };
}

// Only explicit choices can translate foreign rule destinations. Built-ins are portable.
export function reuseRules(
  current: Plan,
  from: Plan,
  outlets: Map<string, string>,
  subset?: string,
): Plan | undefined {
  const rules: Plan["rules"] = [];
  for (const rule of from.rules) {
    const key = JSON.stringify(rule.policy);
    if (subset && (rule.type === "MATCH" || key !== subset)) continue;
    if (rule.policy.kind === "builtin") {
      rules.push(rule);
      continue;
    }
    const id = outlets.get(key);
    if (!id || !current.groups.some((g) => g.id === id)) return;
    rules.push({ ...rule, policy: { kind: "group", id } });
  }
  if (!rules.length) return;
  return { ...current, rules: subset ? [...rules, ...current.rules] : rules };
}

// A fixed endpoint needs a separate choice even when several endpoints share a source.
// Unbound aliases don't match any existing input by accident.
export const nodeSlot = /^pick_node_(\d+)_[0-9a-f]{12}$/;
export const sourceSlot = /^pick_source_(\d+)_[0-9a-f]{12}$/;
export function bindSlot(plan: Plan, alias: string, value: string): Plan {
  return {
    ...plan,
    groups: plan.groups.map((group) => ({
      ...group,
      members: group.members.map((m): Member => {
        if (m.kind !== "nodes" || m.source_alias !== alias) return m;
        if (nodeSlot.test(alias)) return { kind: "node", ref: value };
        const { source_alias, ...filter } = m;
        return { ...filter, source_id: value };
      }),
    })),
  };
}
export function portablePlan(plan: Plan, nodeName: string) {
  const slots = new Map<string, string>();
  const slot = (id: string, kind: string) => {
    if (!slots.has(id))
      slots.set(
        id,
        "pick_" +
          kind +
          "_" +
          (slots.size + 1) +
          "_" +
          crypto.randomUUID().slice(-12),
      );
    return slots.get(id)!;
  };
  const convert = (m: Member): Member => {
    if (m.kind === "node")
      return { kind: "nodes", source_alias: slot(m.ref, "node") };
    if (m.kind === "nodes" && m.source_id) {
      const { source_id, ...filter } = m;
      return { ...filter, source_alias: slot(source_id, "source") };
    }
    return m;
  };
  const groups = plan.groups.map((g) => ({
    ...g,
    members: g.members.map(convert),
  }));
  const policies = new Map<string, Policy>();
  const rules = plan.rules.map(({ comment, ...r }) => {
    if (r.policy.kind !== "node") return r;
    const { ref } = r.policy;
    if (!policies.has(ref)) {
      const id = crypto.randomUUID();
      let n = groups.length + 1;
      while (groups.some((g) => g.name === nodeName + " " + n)) n++;
      groups.push({
        id,
        name: nodeName + " " + n,
        type: "select",
        members: [convert(r.policy)],
      });
      policies.set(ref, { kind: "group", id });
    }
    return { ...r, policy: policies.get(ref)! };
  });
  return { schema_version: 1, groups, rules };
}

// Resolve private aliases in the donor's namespace, never by coincidence in the recipient.
export function resolveSourceIds(plan: Plan, inputs: OutputInputs): Plan {
  const aliases = new Map(
    inputs
      .filter((i) => i.source_alias)
      .map((i) => [i.source_alias, i.source_id]),
  );
  return {
    ...plan,
    groups: plan.groups.map((g) => ({
      ...g,
      members: g.members.map((m) => {
        if (m.kind !== "nodes" || !m.source_alias || m.source_id) return m;
        const source_id = aliases.get(m.source_alias);
        if (!source_id) return m;
        const { source_alias, ...rest } = m;
        return { ...rest, source_id };
      }),
    })),
  };
}

export function groupPlan(plan: Plan, id: string): Plan {
  return {
    groups: withDependencies(plan, [id]),
    rules: [{ type: "MATCH", policy: { kind: "group", id } }],
  };
}

// Removing the only restriction or an upstream dependency could silently broaden access.
export function allSources(plan: Plan): Plan | undefined {
  const groups: Group[] = [];
  for (const g of plan.groups) {
    const members: Member[] = [];
    for (const m of g.members) {
      if (
        m.kind === "node" ||
        (m.kind === "nodes" &&
          (m.upstream_group || nodeSlot.test(m.source_alias ?? "")))
      )
        return;
      if (m.kind !== "nodes" || !(m.source_id || m.source_alias)) {
        members.push(m);
        continue;
      }
      const { source_id, source_alias, ...rest } = m;
      if (!rest.region && !rest.name_contains && !rest.tag && !rest.protocol)
        return;
      if (!members.some((x) => JSON.stringify(x) === JSON.stringify(rest)))
        members.push(rest);
    }
    groups.push({ ...g, members });
  }
  return { ...plan, groups };
}

type Filter = Extract<Member, { kind: "nodes" }>;
export type LinkNeed = {
  type: "source" | "node";
  choice: string;
  alias?: string;
  groups: Set<string>;
  upstream: Set<string>;
};

// Only map references present in the chosen part. Preserve filters and never add inputs.
export function mapCopy(
  plan: Plan,
  nodes: Candidate[],
  picks: ReadonlyMap<string, string>,
) {
  const needs = new Map<string, LinkNeed>();
  const available = new Set(
    nodes.filter((n) => n.compatible).map((n) => n.source_id),
  );
  const refs = new Set(nodes.filter((n) => n.compatible).map((n) => n.ref));
  const upstream = new Map<
    string,
    { source: string; name: string; choice: string }
  >();
  function mapMember(m: Member, group: string): Member {
    if (m.kind !== "node" && m.kind !== "nodes") return m;
    const alias = m.kind === "nodes" ? m.source_alias : undefined;
    const fixed = m.kind === "node" || nodeSlot.test(alias ?? "");
    if (m.kind === "node" && refs.has(m.ref)) return m;
    const identity = m.kind === "node" ? m.ref : m.source_id || alias;
    if (!identity) return m;
    const key = (fixed ? "node:" : "source:") + identity;
    const fallback =
      m.kind === "nodes"
        ? (m.source_id ??
          nodes.find((n) => n.source_alias === alias)?.source_id)
        : undefined;
    const value = picks.get(key) ?? fallback ?? "";
    const choice = (fixed ? refs : available).has(value) ? value : "";
    const need = needs.get(key) ?? {
      type: fixed ? "node" : "source",
      choice,
      alias,
      groups: new Set<string>(),
      upstream: new Set<string>(),
    };
    needs.set(key, need);
    need.groups.add(group);
    if (m.kind === "nodes" && m.upstream_group)
      need.upstream.add(m.upstream_group);
    if (!choice) return m;
    if (fixed) return { kind: "node", ref: choice };
    const { source_alias, ...rest } = m as Filter;
    if (rest.upstream_group) {
      const name = rest.upstream_group;
      const upstreamKey = JSON.stringify([key, choice, name]);
      const pick = picks.get(upstreamKey) ?? name;
      upstream.set(upstreamKey, { source: choice, name, choice: pick });
      rest.upstream_group = pick;
    }
    return { ...rest, source_id: choice };
  }
  const groups = plan.groups.map((g) => ({
    ...g,
    members: g.members.map((m) => mapMember(m, g.name)),
  }));
  const rules = plan.rules.map((r, i) =>
    r.policy.kind !== "node"
      ? r
      : { ...r, policy: mapMember(r.policy, "#" + (i + 1)) as Policy },
  );
  return { mapped: { groups, rules }, needs, upstream };
}

export const groupTypes = [
  "select",
  "url-test",
  "fallback",
  "load-balance",
] as const;
