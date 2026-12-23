import type {
  SmartRouting, RoutingRuleSets,
  ClientDns,
  RecipePlan,
  SubscriptionTarget,
  SourcePurpose,
  RouteIssue,
} from "@palsproxy/contracts";
import {
  routeDestinationText,
  parseDestinationText,
} from "@palsproxy/contracts/destination-text";
import { defaultRuleSets, autoServiceHint, eligibleHint, isExchangeDestination, regionHint, smartRouting } from "./smart-routing.ts";
import { upstreamPurpose, upstreamPurposes } from "./upstream-purposes.ts";
import type { RecipeInputNode, recipeContext } from "./recipe.ts";
import type { RenderNode } from "./render.ts";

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
export type SourcePurposeDeclaration = {
  id: string;
  purposes: SourcePurpose[];
};
export function declaredSourcePurposes(nodes: readonly RecipeInputNode[]) {
  const declarations = new Map<string, SourcePurpose[]>();
  for (const node of nodes) {
    if (node.source_purposes?.length)
      declarations.set(node.source_id, node.source_purposes);
  }
  return Array.from(declarations, ([id, purposes]) => ({ id, purposes }));
}

// Keep these rules after explicit source destinations and before the proxy fallback.
export function directRules(target: SubscriptionTarget): RecipePlan["rules"] {
  const policy = { kind: "builtin", name: "DIRECT" } as const;
  const domains = [
    "localhost",
    "local",
    "lan",
    "home.arpa",
    "cn",
    "baidu.com",
    "bdstatic.com",
    "qq.com",
    "wechat.com",
    "gtimg.com",
    "taobao.com",
    "tmall.com",
    "alicdn.com",
    "alipay.com",
    "jd.com",
    "360buyimg.com",
    "bilibili.com",
    "bilivideo.com",
    "hdslb.com",
    "douyin.com",
    "douyinvod.com",
    "zhihu.com",
    "zhimg.com",
    "163.com",
    "weibo.com",
    "xiaohongshu.com",
    "xhscdn.com",
    // First-party domains and dedicated asset hosts. Multi-tenant cloud and
    // object storage endpoints still use the destination IP check.
    "baidustatic.com",
    "weixin.com", "tenpay.com", "tencent.com", "qqmail.com",
    "weiyun.com", "soso.com", "sogou.com", "sogoucdn.com",
    "alipayobjects.com", "1688.com", "dingtalk.com", "dingding.xin",
    "aliyun.com", "aliyundrive.com", "alipan.com", "jdcloud.com", "jdpay.com",
    "pinduoduo.com", "yangkeduo.com", "pddpic.com",
    "meituan.com", "meituan.net", "dianping.com", "ele.me", "amap.com", "autonavi.com",
    "ctrip.com", "qunar.com",
    "mi.com", "miui.com", "xiaomi.com", "huawei.com", "huaweicloud.com",
    "b23.tv", "biliapi.net", "biliapi.com", "acgvideo.com",
    "iqiyi.com", "iqiyipic.com", "youku.com", "ykimg.com", "mgtv.com", "hunantv.com",
    "douyinpic.com", "douyincdn.com", "toutiao.com", "toutiaoimg.com", "byteimg.com",
    "kuaishou.com", "gifshow.com", "ksapisrv.com", "kwimgs.com",
    "netease.com", "126.com", "127.net", "163yun.com", "music.126.net",
    "sina.com", "weibo.net", "douban.com", "doubanio.com", "smzdm.com",
    "csdn.net", "cnblogs.com", "gitee.com", "gitcode.com", "oschina.net",
    "jianshu.com", "jianshu.io", "segmentfault.com", "sspai.com",
    "kingsoft.com", "shimo.im", "yuque.com", "feishucdn.com",
  ];
  const networks = [
    "127.0.0.0/8",
    "10.0.0.0/8",
    "172.16.0.0/12",
    "192.168.0.0/16",
    "169.254.0.0/16",
    "224.0.0.0/4",
    "::1/128",
    "fc00::/7",
    "fe80::/10",
    "ff00::/8",
  ];
  const rules: RecipePlan["rules"] = domains.map((value) => ({
    type: "DOMAIN-SUFFIX",
    value,
    policy,
  }));
  for (const value of networks)
    rules.push({
      type: value.includes(":") ? "IP-CIDR6" : "IP-CIDR",
      value,
      policy,
    });
  if (target !== "sing-box") rules.push({ type: "GEOIP", value: "CN", policy });
  return rules;
}

/** Exact upstream claims select only members of the actual declaring group. */
export function builtinRecipe(
  input: readonly RecipeInputNode[],
  declarations = input,
  issues?: RouteIssue[],
  sourcePurposes: readonly SourcePurposeDeclaration[] = declaredSourcePurposes(
    declarations,
  ),
  target: SubscriptionTarget = "clash-meta",
  routing?: SmartRouting & { dns?: ClientDns },
  sets = defaultRuleSets,
  fallbacks?: string[],
): RecipePlan {
  const nodes = input.map((node) => ({ ref: recipeNodeRef(node) }));
  const groups: RecipePlan["groups"] = [
    {
      id: "default",
      name: "PalsProxy",
      type: "select",
      members: nodes.map(({ ref }) => ({ kind: "node", ref })),
    },
  ];
  const labels = input.map((node) => {
    const purposes = new Set(
      node.upstream_groups?.map((label) => upstreamPurpose(label)?.id),
    );
    for (const route of node.upstream_routes ?? []) purposes.add(route.purpose);
    return purposes;
  });
  const selectors = new Map<string, string>();
  for (const purpose of upstreamPurposes) {
    const members = nodes.flatMap(({ ref }, index) =>
      labels[index].has(purpose.id) ? [{ kind: "node" as const, ref }] : [],
    );
    if (members.length) {
      groups.push({
        id: purpose.id,
        name: purpose.name,
        type: "select",
        members,
      });
      selectors.set(
        purpose.id + ":" + members.map((member) => member.ref).join(","),
        purpose.id,
      );
    }
  }
  const claims = new Map<
    string,
    {
      purpose: string;
      ownerName?: string;
      conflict: boolean;
      members: Map<string, { kind: "node"; ref: string }>;
    }
  >();
  const available = new Map(nodes.map(({ ref }, i) => [ref, input[i]]));
  for (const node of declarations) {
    if (!node.upstream_routes?.length) continue;
    const ref = recipeNodeRef(node);
    for (const route of node.upstream_routes ?? []) {
      // Keep login, API and market data on one service policy. An imported
      // hostname hint must not split them. Explicit owner claims still apply.
      if (isExchangeDestination(route.hostname, sets)) continue;
      // The importer resolved this exact group membership before capping the node's label list.
      const claim = claims.get(route.hostname) ?? {
        purpose: route.purpose,
        conflict: false,
        members: new Map(),
      };
      if (claim.purpose !== route.purpose) claim.conflict = true;
      const candidate = available.get(ref);
      if (
        candidate &&
        eligibleHint(route.hostname, regionHint(candidate).region, routing, sets)
      )
        claim.members.set(ref, { kind: "node", ref });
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
        claim = {
          purpose: "owner:" + rule.name,
          ownerName: rule.name,
          conflict: false,
          members: new Map(),
        };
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
  const suffixes = new Set(
    sourcePurposes.flatMap((source) =>
      source.purposes.flatMap((rule) =>
        "suffix" in rule ? [rule.suffix] : [],
      ),
    ),
  );
  const destinations = Array.from(claims, ([text, claim]) => {
    const destination = parseDestinationText(text);
    const match =
      "hostname" in destination
        ? { type: "DOMAIN" as const, value: destination.hostname }
        : "suffix" in destination
          ? { type: "DOMAIN-SUFFIX" as const, value: destination.suffix }
          : {
              type: destination.cidr.includes(":")
                ? ("IP-CIDR6" as const)
                : ("IP-CIDR" as const),
              value: destination.cidr,
            };
    const order =
      match.type === "DOMAIN" ? 0 : match.type === "DOMAIN-SUFFIX" ? 1 : 2;
    const specificity =
      order === 2
        ? Number(match.value.split("/")[1])
        : order === 1
          ? match.value.length
          : 0;
    return { match, claim, destination, order, specificity };
  });
  destinations.sort(
    (a, b) => a.order - b.order || b.specificity - a.specificity,
  );
  for (const { destination, match, claim } of destinations) {
    if (!claim.ownerName && suffixes.size && "hostname" in destination) {
      const labels = destination.hostname.split(".");
      if (
        labels.some((_, index) => suffixes.has(labels.slice(index).join(".")))
      )
        continue;
    }
    // Imported hints may fall back. Conflicting owner declarations keep the destination blocked.
    if (claim.conflict) {
      issues?.push({
        ...destination,
        reason: claim.ownerName
          ? "conflicting_source_purposes"
          : "conflicting_purposes",
      });
      if (claim.ownerName)
        rules.push({ ...match, policy: { kind: "builtin", name: "REJECT" } });
      continue;
    }
    if (!claim.members.size) {
      // Defer only recognized, automatic service hints to the service rules.
      // Keep explicit pins, private destinations and owner declarations strict.
      if (!claim.ownerName && "hostname" in destination &&
          autoServiceHint(destination.hostname, routing, sets)) continue;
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
        id,
        name:
          claim.ownerName ??
          "Upstream " + groups.length + " · " + match.value.slice(0, 58),
        type: "select",
        members: [...claim.members.values()],
      });
      selectors.set(selector, id);
    }
    rules.push({ ...match, policy: { kind: "group", id } });
  }
  smartRouting(input, groups, rules, target, routing, sets, fallbacks);
  // Only an explicit local MagicDNS suffix returning real IPs opts in.
  // Never bypass CGNAT for a normal public resolver or the recommended profile.
  const dns = routing?.dns;
  if (dns && typeof dns === "object") {
    const direct = { kind: "builtin", name: "DIRECT" } as const;
    const start = rules.length;
    for (const rule of dns.rules) {
      const suffix = rule["domain-suffix"]?.toLowerCase();
      const server = dns.servers[rule.server];
      if (!suffix || !(suffix === "ts.net" || suffix.endsWith(".ts.net")) ||
          (dns.mode === "fake-ip" && rule["fake-ip"] !== false) ||
          server?.nameservers.length !== 1 || server.nameservers[0] !== "system" ||
          (server.via && server.via !== "DIRECT")) continue;
      rules.push({ type: "DOMAIN-SUFFIX", value: suffix, policy: direct });
    }
    if (rules.length > start)
      rules.push({ type: "IP-CIDR", value: "100.64.0.0/10", policy: direct });
  }
  return {
    sdk_version: "1",
    target: "clash-meta",
    nodes,
    groups,
    rules: [
      ...rules,
      ...directRules(target),
      { type: "MATCH", policy: { kind: "group", id: "default" } },
    ],
  };
}

// A personal copy can capture the current service data without changing fixed SDK versions.
declare const siteRuleSnapshot: RoutingRuleSets | undefined;

// SDK copies receive only the authorized metadata. The native entry also accepts
// pre-admission declarations to preserve restrictions when candidates disappear.
export default function build(ctx: ReturnType<typeof recipeContext>) {
  const nodes = ctx.nodes.map(({ ref, name, protocol, ...metadata }) => {
    const [source_id, node_id] = ref.split(":");
    return { source_id, node_id, node: { name, protocol }, ...metadata };
  });
  return builtinRecipe(
    nodes,
    nodes,
    undefined,
    undefined,
    ctx.target,
    ctx.params as SmartRouting,
    typeof siteRuleSnapshot === "undefined" ? defaultRuleSets : siteRuleSnapshot,
  );
}
