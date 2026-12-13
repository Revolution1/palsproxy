import {
  recipePlanSchema,
  recipeParameterValuesSchema,
  type RecipeParameters,
  type RecipePlan,
  type SubscriptionTarget,
  type SourcePurpose,
  routeDestinationText, parseDestinationText,
  type RouteIssue,
} from "@palsproxy/contracts";
import { upstreamPurpose, upstreamPurposes } from "./upstream-purposes.ts";
import type { RenderNode } from "./render.ts";
/** Script planning needs only public metadata, never a synthetic connection. */
export type RecipeInputNode = Pick<
  RenderNode,
  "source_id" | "node_id" | "source_alias" | "upstream_groups" | "upstream_routes" | "source_purposes" | "tags" | "blocked_hostnames"
> & {
  node: Pick<RenderNode["node"], "name" | "protocol">;
};
export const recipeNodeRef = (
  node: Pick<RenderNode, "source_id" | "node_id">,
) => node.source_id.toLowerCase() + ":" + node.node_id.toLowerCase();
export class RecipeError extends Error {
  readonly code: string;
  readonly path: readonly PropertyKey[];
  constructor(code: string, path: readonly PropertyKey[] = []) {
    super(code);
    this.code = code;
    this.path = path;
    this.name = "RecipeError";
  }
}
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
export type SourcePurposeDeclaration = { id: string; purposes: SourcePurpose[] };
function declaredSourcePurposes(nodes: readonly RecipeInputNode[]) {
  const declarations = new Map<string, SourcePurpose[]>();
  for (const node of nodes) {
    if (node.source_purposes?.length) declarations.set(node.source_id, node.source_purposes);
  }
  return Array.from(declarations, ([id, purposes]) => ({ id, purposes }));
}

// Keep these rules after explicit source destinations and before the proxy fallback.
function directRules(target: SubscriptionTarget): RecipePlan["rules"] {
  const policy = { kind: "builtin", name: "DIRECT" } as const;
  const domains = [
    "localhost", "local", "lan", "home.arpa", "cn",
    "baidu.com", "bdstatic.com", "qq.com", "wechat.com", "gtimg.com",
    "taobao.com", "tmall.com", "alicdn.com", "alipay.com", "jd.com", "360buyimg.com",
    "bilibili.com", "bilivideo.com", "hdslb.com", "douyin.com", "douyinvod.com",
    "zhihu.com", "zhimg.com", "163.com", "weibo.com", "xiaohongshu.com", "xhscdn.com",
  ];
  const networks = [
    "127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16",
    "::1/128", "fc00::/7", "fe80::/10",
  ];
  const rules: RecipePlan["rules"] = domains.map(value => ({ type: "DOMAIN-SUFFIX", value, policy }));
  for (const value of networks)
    rules.push({ type: value.includes(":") ? "IP-CIDR6" : "IP-CIDR", value, policy });
  if (target !== "sing-box") rules.push({ type: "GEOIP", value: "CN", policy });
  return rules;
}

/** Exact upstream claims select only members of the actual declaring group. */
export function builtinRecipe(
  input: readonly RecipeInputNode[],
  declarations = input,
  issues?: RouteIssue[],
  sourcePurposes: readonly SourcePurposeDeclaration[] = declaredSourcePurposes(declarations),
  target: SubscriptionTarget = "clash-meta",
): RecipePlan {
  const nodes = input.map((node) => ({ ref: recipeNodeRef(node) }));
  const groups: RecipePlan["groups"] = [
    { id: "default", name: "PalsProxy", type: "select", members: nodes.map(({ ref }) => ({ kind: "node", ref })) },
  ];
  const labels = input.map((node) => {
    const purposes = new Set(node.upstream_groups?.map((label) => upstreamPurpose(label)?.id));
    for (const route of node.upstream_routes ?? []) purposes.add(route.purpose);
    return purposes;
  });
  const selectors = new Map<string, string>();
  for (const purpose of upstreamPurposes) {
    const members = nodes.flatMap(({ ref }, index) =>
      labels[index].has(purpose.id) ? [{ kind: "node" as const, ref }] : [],
    );
    if (members.length) {
      groups.push({ id: purpose.id, name: purpose.name, type: "select", members });
      selectors.set(purpose.id + ":" + members.map((member) => member.ref).join(","), purpose.id);
    }
  }
  const claims = new Map<string, {
    purpose: string;
    ownerName?: string;
    conflict: boolean;
    members: Map<string, { kind: "node"; ref: string }>;
  }>();
  const available = new Set(nodes.map(({ ref }) => ref));
  for (const node of declarations) {
    if (!node.upstream_routes?.length) continue;
    const ref = recipeNodeRef(node);
    for (const route of node.upstream_routes ?? []) {
      // The importer resolved this exact group membership before capping the node's label list.
      const claim = claims.get(route.hostname) ?? {
        purpose: route.purpose, conflict: false, members: new Map(),
      };
      if (claim.purpose !== route.purpose) claim.conflict = true;
      if (available.has(ref)) claim.members.set(ref, { kind: "node", ref });
      claims.set(route.hostname, claim);
    }
  }
  // Explicit source declarations supersede imported hints for the same destination.
  const bySource = new Map<string, RecipeInputNode[]>();
  for (const node of input) {
    const list = bySource.get(node.source_id);
    if (list) list.push(node);
    else bySource.set(node.source_id, [node]);
  }
  for (const source of sourcePurposes) {
    for (const rule of source.purposes) {
      const destination = routeDestinationText(rule);
      let claim = claims.get(destination);
      if (!claim?.ownerName) {
        claim = { purpose: "owner:" + rule.name, ownerName: rule.name, conflict: false, members: new Map() };
        claims.set(destination, claim);
      }
      if (claim.ownerName !== rule.name) claim.conflict = true;
      for (const node of bySource.get(source.id) ?? []) {
        if (rule.tag && !node.tags?.includes(rule.tag)) continue;
        const ref = recipeNodeRef(node);
        claim.members.set(ref, { kind: "node", ref });
      }
    }
  }
  const rules: RecipePlan["rules"] = [];
  // Source-defined suffixes include the apex. A more specific owner declaration wins.
  const suffixes = new Set(sourcePurposes.flatMap((source) =>
    source.purposes.flatMap((rule) => "suffix" in rule ? [rule.suffix] : [])));
  const destinations = Array.from(claims, ([text, claim]) => {
    const destination = parseDestinationText(text);
    const match = "hostname" in destination ? { type: "DOMAIN" as const, value: destination.hostname }
      : "suffix" in destination ? { type: "DOMAIN-SUFFIX" as const, value: destination.suffix }
      : { type: destination.cidr.includes(":") ? "IP-CIDR6" as const : "IP-CIDR" as const, value: destination.cidr };
    const order = match.type === "DOMAIN" ? 0 : match.type === "DOMAIN-SUFFIX" ? 1 : 2;
    const specificity = order === 2 ? Number(match.value.split("/")[1]) : order === 1 ? match.value.length : 0;
    return { match, claim, destination, order, specificity };
  });
  destinations.sort((a, b) => a.order - b.order || b.specificity - a.specificity);
  for (const { destination, match, claim } of destinations) {
    if (!claim.ownerName && suffixes.size && "hostname" in destination) {
      const labels = destination.hostname.split(".");
      if (labels.some((_, index) => suffixes.has(labels.slice(index).join(".")))) continue;
    }
    // Imported hints may fall back. Conflicting owner declarations keep the destination blocked.
    if (claim.conflict) {
      issues?.push({ ...destination, reason: claim.ownerName ? "conflicting_source_purposes" : "conflicting_purposes" });
      if (claim.ownerName)
        rules.push({ ...match, policy: { kind: "builtin", name: "REJECT" } });
      continue;
    }
    if (!claim.members.size) {
      issues?.push({ ...destination, reason: "no_eligible_candidate" });
      rules.push({ ...match, policy: { kind: "builtin", name: "REJECT" } });
      continue;
    }
    const selector = claim.purpose + ":" + [...claim.members.keys()].join(",");
    let id = selectors.get(selector);
    if (!id) {
      if (groups.length >= 100) throw new RecipeError("invalid_recipe_plan");
      id = "upstream-" + groups.length;
      groups.push({
        id, name: claim.ownerName ?? "Upstream " + groups.length + " · " + match.value.slice(0, 58),
        type: "select", members: [...claim.members.values()],
      });
      selectors.set(selector, id);
    }
    rules.push({ ...match, policy: { kind: "group", id } });
  }
  return {
    sdk_version: "1",
    target: "clash-meta",
    nodes,
    groups,
    rules: [...rules, ...directRules(target), { type: "MATCH", policy: { kind: "group", id: "default" } }],
  };
}
/** Rebuild only when filtering can change an upstream destination policy. */
export function filteredBuiltinRecipe(nodes: readonly RecipeInputNode[], original: readonly RecipeInputNode[], sourcePurposes = declaredSourcePurposes(original), target: SubscriptionTarget = "clash-meta") {
  if (sourcePurposes.length || nodes.length !== original.length && original.some((node) => node.upstream_routes?.length))
    return builtinRecipe(nodes, original, undefined, sourcePurposes, target);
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
