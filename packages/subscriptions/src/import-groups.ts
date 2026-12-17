import { upstreamTiming, type UpstreamPolicy, maxUpstreamHints, upstreamGroupNameSchema, upstreamRouteSchema, type ManualNode, type UpstreamRoute, z } from "@palsproxy/contracts";
import { upstreamPurpose } from "./upstream-purposes.ts";

const groupSchema = z.object({
  name: upstreamGroupNameSchema,
  ...upstreamTiming,
  type: z.enum(["select", "url-test", "fallback", "load-balance"]).optional(),
  proxies: z.array(upstreamGroupNameSchema).max(1000).default([]),
  use: z.array(z.string()).max(0).optional(),
  "include-all": z.boolean().optional(),
  "include-all-proxies": z.boolean().optional(),
  "include-all-providers": z.boolean().optional(),
  filter: z.string().max(512).default(""),
  "exclude-filter": z.string().max(512).default(""),
  "empty-fallback": upstreamGroupNameSchema.default("COMPATIBLE"),
  "exclude-type": z.string().max(512).default(""),
});
const groupTypes = { select: "selector", "url-test": "urltest", fallback: "fallback", "load-balance": "loadbalance" };
const reserved = new Set(["DIRECT", "REJECT", "REJECT-DROP", "COMPATIBLE", "PASS", "PASS-RULE"]);

// Mihomo accepts regexp2 expressions. Only evaluate literal alternatives locally.
function literalFilters(expression: string) {
  if (!expression) return [];
  const terms = expression.split(/[|`]/u);
  return terms.every((term) => term.length && /^[\p{L}\p{N}\p{M}\p{So} _-]+$/u.test(term)) ? terms : null;
}

function localMembers(group: z.infer<typeof groupSchema>, nodeNames: ReadonlySet<string>,
  types: ReadonlyMap<string, string>, hasProviders: boolean): string[] | null {
  if (hasProviders && (group["include-all"] || group["include-all-providers"])) return null;
  const includeLocal = group["include-all"] || group["include-all-proxies"];
  const include = literalFilters(includeLocal ? group.filter : "");
  const exclude = literalFilters(group["exclude-filter"]);
  if (!include || !exclude || (!includeLocal && !group.proxies.length)) return null;

  const candidates = new Set(group.proxies);
  if (includeLocal) {
    for (const name of nodeNames) {
      if (!include.length || include.some((term) => name.includes(term))) candidates.add(name);
    }
  }
  const excludedTypes = new Set(group["exclude-type"].toLowerCase().split("|").filter(Boolean));
  const members: string[] = [];
  for (const name of candidates) {
    if (exclude.some((term) => name.includes(term))) continue;
    const type = types.get(name);
    if (excludedTypes.size && !type) return null;
    if (!type || !excludedTypes.has(type)) members.push(name);
  }
  if (members.length) return members;
  const fallback = group["empty-fallback"];
  return nodeNames.has(fallback) || reserved.has(fallback) ? [fallback] : null;
}

/** Keep resolvable local group memberships. Never follow remote providers or run code. */
function upstreamMemberships(raw: unknown, nodes: readonly Pick<ManualNode, "name" | "protocol">[], hasProviders: boolean, policies: UpstreamPolicy[]) {
  const result = new Map<string, string[]>();
  if (!Array.isArray(raw) || raw.length > 100) return result;
  const types = new Map(Array.from(reserved, (name) => [name, name.toLowerCase().replaceAll("-", "")] as const));
  const ambiguous = new Set<string>();
  for (const { name, protocol } of nodes) {
    if (types.has(name)) ambiguous.add(name);
    types.set(name, protocol === "ss" ? "shadowsocks" : protocol === "socks" ? "socks5" : protocol);
  }
  const nodeNames = new Set(nodes.map((node) => node.name));
  const groups = new Map<string, z.infer<typeof groupSchema>>();
  for (const entry of raw) {
    if (!entry || typeof entry.name !== "string") continue;
    // An unresolved group still occupies its name, including in parent groups.
    if (types.has(entry.name)) ambiguous.add(entry.name);
    const parsed = groupSchema.safeParse(entry);
    types.set(entry.name, parsed.success && parsed.data.type ? groupTypes[parsed.data.type] : "");
    if (parsed.success) groups.set(entry.name, parsed.data);
  }
  const resolved = new Map<string, Set<string> | null>();
  const active = new Set<string>();
  const resolve = (name: string): Set<string> | null => {
    if (ambiguous.has(name) || active.has(name)) return null;
    if (resolved.has(name)) return resolved.get(name)!;
    if (nodeNames.has(name)) return new Set([name]);
    if (reserved.has(name)) return new Set();
    const group = groups.get(name);
    const members = group && localMembers(group, nodeNames, types, hasProviders);
    if (!members) return null;
    active.add(name);
    const nodes = new Set<string>();
    for (const member of members) {
      const nested = resolve(member);
      if (!nested) {
        active.delete(name);
        resolved.set(name, null);
        return null;
      }
      for (const node of nested) nodes.add(node);
    }
    active.delete(name);
    resolved.set(name, nodes);
    return nodes;
  };
  const positions = new Map(nodes.map((n, i) => [n.name, i]));
  for (const [name, group] of groups) {
    const leaves = resolve(name);
    if (!leaves) continue;
    const members = localMembers(group, nodeNames, types, hasProviders)!;
    const supported = members.every(m => !reserved.has(m) || m === "DIRECT" || m === "REJECT");
    const { interval, tolerance, lazy, timeout, strategy } = group;
    policies.push({
      name, type: supported ? group.type ?? "select" : "unsupported",
      members: members.map(m => positions.get(m) ?? m),
      ...(interval !== undefined ? { interval } : {}),
      ...(tolerance !== undefined ? { tolerance } : {}),
      ...(lazy !== undefined ? { lazy } : {}),
      ...(timeout !== undefined ? { timeout } : {}),
      ...(group.type === "load-balance" && strategy ? { strategy } : {}),
    });
    for (const node of leaves) {
      const list = result.get(node) ?? [];
      list.push(name);
      result.set(node, list);
    }
  }
  return result;
}

/** Import exact destination suggestions for locally resolved, recognized purpose groups. */
function groupRoutes(raw: unknown, localGroups: ReadonlySet<string>) {
  const declarations = new Map<string, UpstreamRoute[]>();
  if (!Array.isArray(raw) || !localGroups.size) return declarations;
  const claimed = new Set<string>();
  const earlierSuffixes = new Set<string>();
  let imported = 0;
  for (const entry of raw) {
    if (typeof entry !== "string" || entry.length > 360) break;
    const fields = entry.split(",").map((field) => field.trim());
    // Clash uses the first matching rule. A rule-set or other unsupported matcher
    // can select an unknown subset of destinations, so later claims are uncertain.
    if (fields.length !== 3 || !["DOMAIN", "DOMAIN-SUFFIX"].includes(fields[0])) break;
    if (fields[0] === "DOMAIN-SUFFIX") {
      const suffix = fields[1].toLowerCase();
      if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(suffix)) break;
      earlierSuffixes.add(suffix);
      continue;
    }
    const hostname = fields[1].toLowerCase();
    if (claimed.has(hostname)) continue;
    const labels = hostname.split(".");
    if (earlierSuffixes.size && labels.some((_, i) => earlierSuffixes.has(labels.slice(i).join(".")))) continue;
    claimed.add(hostname);
    const group = fields[2];
    const candidate = upstreamRouteSchema.safeParse({
      hostname,
      purpose: localGroups.has(group) ? upstreamPurpose(group)?.id : undefined,
    });
    if (!candidate.success) continue;
    const routes = declarations.get(group) ?? [];
    routes.push(candidate.data);
    declarations.set(group, routes);
    if (++imported === maxUpstreamHints) break;
  }
  return declarations;
}

export function importUpstreamMetadata(rawGroups: unknown, rawRules: unknown,
  nodes: readonly Pick<ManualNode, "name" | "protocol">[], hasProviders: boolean) {
  const upstreamPolicies: UpstreamPolicy[] = [];
  const upstreamGroups = upstreamMemberships(rawGroups, nodes, hasProviders, upstreamPolicies);
  const names = new Set(Array.from(upstreamGroups.values()).flat());
  const declarations = groupRoutes(rawRules, names);
  const upstreamRoutes = new Map<string, UpstreamRoute[]>();
  for (const [node, memberships] of upstreamGroups) {
    const routes = memberships.flatMap((group) => declarations.get(group) ?? []);
    if (routes.length) upstreamRoutes.set(node, routes);
    // Named template selectors use the original label order. Limit labels only after resolving routes.
    if (memberships.length > maxUpstreamHints) upstreamGroups.set(node, memberships.slice(0, maxUpstreamHints));
  }
  return {
    ...(upstreamPolicies.length ? { upstreamPolicies } : {}),
    ...(upstreamGroups.size ? { upstreamGroups } : {}),
    ...(upstreamRoutes.size ? { upstreamRoutes } : {}),
  };
}
