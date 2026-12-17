import type { Source, UpstreamPolicy, RecipePlan } from "@palsproxy/contracts";
import { RecipeError } from "./official-routing.ts";

type Group = RecipePlan["groups"][number];
type Resolved = {
  policy: UpstreamPolicy;
  ids: Set<string>;
  unsupported: boolean;
  fallback: boolean;
  balance: boolean;
  mihomoStrategy: boolean;
  timed: boolean;
  builtins: Set<string>;
};

// Resolve positions against the full snapshot once, before selection, renaming,
// compatibility filtering or admission. Only the admitted references can be emitted.
export class UpstreamIndex {
  readonly groups = new Map<string, Resolved>();
  readonly ids: string[];
  readonly names: string[] = [];
  constructor(source: Pick<Source, "nodes" | "upstream_policies">) {
    this.ids = source.nodes.map((n) => n.id);
    const policies = new Map(source.upstream_policies?.map((g) => [g.name, g]));
    if (policies.size !== source.upstream_policies?.length) return;
    const seen = new Set<string>();
    const resolve = (name: string): Resolved | undefined => {
      if (seen.has(name)) return this.groups.get(name);
      seen.add(name);
      const policy = policies.get(name);
      if (!policy || name === "DIRECT" || name === "REJECT") return;
      const ids = new Set<string>(),
        builtins = new Set<string>();
      let fallback = policy.type === "fallback";
      let unsupported = policy.type === "unsupported";
      let balance = policy.type === "load-balance";
      let mihomoStrategy =
        balance &&
        !!policy.strategy &&
        policy.strategy !== "consistent-hashing";
      let timed = policy.type !== "select";
      for (const m of policy.members) {
        if (typeof m === "number") {
          if (!this.ids[m]) return;
          ids.add(this.ids[m]);
        } else if (m === "DIRECT" || m === "REJECT") builtins.add(m);
        else {
          const child = resolve(m);
          if (!child) return;
          for (const id of child.ids) ids.add(id);
          for (const b of child.builtins) builtins.add(b);
          fallback ||= child.fallback;
          balance ||= child.balance;
          mihomoStrategy ||= child.mihomoStrategy;
          timed ||= child.timed;
          unsupported ||= child.unsupported;
        }
      }
      const result = {
        policy,
        ids,
        fallback,
        balance,
        mihomoStrategy,
        timed,
        unsupported,
        builtins,
      };
      this.groups.set(name, result);
      return result;
    };
    for (const name of policies.keys())
      if (resolve(name)) this.names.push(name);
  }
}

// Share a nested policy between parents, but never across different sources.
export function upstreamExpansion(
  input: readonly {
    source_id: string;
    node_id: string;
    upstream?: UpstreamIndex;
  }[],
  localIds: Set<string>,
  selected: Set<string>,
) {
  const groups: Group[] = [];
  const cache = new Map<string, string>();
  const available = new Map<string, Map<string, string>>();
  for (const n of input) {
    if (!n.upstream) continue;
    const source = available.get(n.source_id) ?? new Map<string, string>();
    source.set(
      n.node_id,
      n.source_id.toLowerCase() + ":" + n.node_id.toLowerCase(),
    );
    available.set(n.source_id, source);
  }
  let serial = 0;
  function expand(
    sourceId: string,
    index: UpstreamIndex,
    name: string,
    path: PropertyKey[],
  ): string {
    const key = sourceId + ":" + name;
    const existing = cache.get(key);
    if (existing) return existing;
    const group = index.groups.get(name);
    if (!group || group.unsupported || localIds.size >= 100)
      throw new RecipeError("template_input_unavailable", path);
    const { type, interval, tolerance, lazy, timeout, strategy } = group.policy;
    if (type === "unsupported")
      throw new RecipeError("template_input_unavailable", path);
    let id: string;
    do {
      id = "up" + ++serial;
    } while (localIds.has(id));
    localIds.add(id);
    cache.set(key, id);
    const members: Group["members"] = [];
    for (const item of group.policy.members) {
      if (typeof item === "number") {
        const ref = available.get(sourceId)?.get(index.ids[item]);
        if (!ref) continue;
        members.push({ kind: "node", ref });
        selected.add(ref);
      } else if (item === "DIRECT" || item === "REJECT") {
        members.push({ kind: "builtin", name: item });
      } else {
        members.push({
          kind: "group",
          id: expand(sourceId, index, item, path),
        });
      }
    }
    // Never turn a filtered-out proxy group into an implicit direct route.
    if (
      !members.length ||
      (group.ids.size &&
        !Array.from(group.ids).some((n) => available.get(sourceId)?.has(n)))
    )
      throw new RecipeError("template_input_unavailable", path);
    groups.push({
      id,
      name,
      type,
      members,
      ...(type !== "select" && interval !== undefined ? { interval } : {}),
      ...(type !== "select" && lazy !== undefined ? { lazy } : {}),
      ...(type === "load-balance" && strategy ? { strategy } : {}),
      ...(type !== "select" && timeout !== undefined ? { timeout } : {}),
      ...(type === "url-test" && tolerance !== undefined ? { tolerance } : {}),
    });
    return id;
  }
  return { groups, expand };
}
