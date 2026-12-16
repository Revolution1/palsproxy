import type { SubscriptionTarget } from "@palsproxy/contracts";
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

export function regionPlan(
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
    name: region,
    type: "url-test",
    members: [{ kind: "nodes", region }],
  }));
  const rest = selected.filter((n) => !n.region);
  if (rest.length)
    groups.push({
      id: "other",
      name: unknown,
      type: "select",
      members: rest.map((n) => ({ kind: "node", ref: n.ref })),
    });
  plan.groups[0].members = groups.map((g) => ({ kind: "group", id: g.id }));
  plan.groups.push(...groups);
  return plan;
}

export function appendGroups(plan: Plan, from: Plan, chosen: string[]) {
  const ids = new Set(chosen);
  const byId = new Map(from.groups.map((g) => [g.id, g]));
  for (const id of ids)
    for (const member of byId.get(id)?.members ?? [])
      if (member.kind === "group") ids.add(member.id);
  const names = new Set(plan.groups.map((g) => g.name));
  const remap = new Map([...ids].map((id) => [id, crypto.randomUUID()]));
  const added = from.groups
    .filter((g) => ids.has(g.id))
    .map((g) => {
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
