import type { Plan, Group } from "./local-routing.ts";

export type Choices = Record<string, "local" | "next">;
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

// Keep ordered rules together: merging rows independently can change precedence.
export function upgradePlan(
  base: Plan,
  local: Plan,
  next: Plan,
  choices: Choices,
) {
  const conflicts: string[] = [];
  const changed: string[] = [];
  const retained: string[] = [];
  function pick<T>(key: string, b: T, l: T, n: T): T {
    if (!same(b, n)) changed.push(key);
    if (same(l, b) || same(l, n)) return n;
    if (!same(b, n)) {
      conflicts.push(key);
      if (choices[key] === "next") return n;
    }
    retained.push(key);
    return l;
  }
  const byId = (plan: Plan) => new Map(plan.groups.map((g) => [g.id, g]));
  const [before, here, after] = [base, local, next].map(byId);
  const groups: Group[] = [];
  const ids = new Set([...after.keys(), ...here.keys(), ...before.keys()]);
  for (const id of ids) {
    const g = pick("group:" + id, before.get(id), here.get(id), after.get(id));
    if (g) groups.push(g);
  }
  const rules = pick("rules", base.rules, local.rules, next.rules);
  return {
    plan: { groups, rules },
    conflicts,
    changed,
    retained,
    unresolved: conflicts.some((k) => !choices[k]),
  };
}
