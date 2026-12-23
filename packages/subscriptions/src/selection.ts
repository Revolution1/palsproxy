import { isNodeListTarget } from "@palsproxy/contracts";
import { listProtocol } from "./list-compatibility.ts";
import type {
  CustomRouting,
  SubscriptionTarget,
  Source,
  NodeSelector,
  NodeMetadata,
} from "@palsproxy/contracts";

import { regionHint } from "./smart-routing.ts";
export { nodeLabelRegion } from "./node-region.ts";

type SourceFacts = {
  name: string;
  metadata?: NodeMetadata;
  upstream_groups?: string[];
  observed_region?: string;
  ip_region?: string;
};

// Resolve against the current snapshot. Never persist a guess as an owner override.
export function sourceRegion(node: SourceFacts) {
  return regionHint({
    node,
    ip_region: node.ip_region,
    upstream_groups: node.upstream_groups,
    region: node.metadata?.region ?? node.observed_region,
    region_source: node.metadata?.region ? "declared" : "agent",
  });
}

/** Select original source metadata before output aliases, scripts or templates. */
export function matchesNodeSelector(
  selector: NodeSelector,
  node: SourceFacts & { id: string; protocol: string },
): boolean {
  if (
    selector.mode !== "fixed" &&
    selector.excluded_node_ids?.includes(node.id)
  )
    return false;
  if (selector.mode === "all") return true;
  if (selector.mode === "fixed") return selector.node_ids.includes(node.id);
  return (
    (!selector.regions?.length ||
      selector.regions.includes(sourceRegion(node).region ?? "")) &&
    (!selector.tags?.length ||
      selector.tags.some((tag) => node.metadata?.tags.includes(tag))) &&
    (!selector.protocols.length ||
      selector.protocols.some((p) => p === node.protocol)) &&
    node.name
      .toLowerCase()
      .includes(selector.name_contains.trim().toLowerCase())
  );
}

const surgeProtocols = new Set([
  "ss",
  "http",
  "socks",
  "vmess",
  "vless",
  "trojan",
  "anytls",
  "hysteria2",
]);

/** Protocol support only. Renderers still reject unsupported transport and settings. */
export function supportsNodeProtocol(
  target: SubscriptionTarget,
  protocol: Source["nodes"][number]["protocol"],
) {
  if (isNodeListTarget(target)) return listProtocol(target, protocol);
  switch (target) {
    case "clash-meta":
      return protocol !== "naive";
    case "sing-box":
      return protocol !== "mieru";
    case "surge-mac":
    case "surge":
      return surgeProtocols.has(protocol);
  }
}

export function matchesTemplateMember(
  member: Extract<
    CustomRouting["groups"][number]["members"][number],
    { kind: "nodes" }
  >,
  node: {
    source_id: string;
    node_id?: string;
    upstream?: import("./upstream.ts").UpstreamIndex;
    name?: string;
    protocol?: string;
    node?: { name:string; protocol:string };
    source_alias?: string;
    tags?: readonly string[];
    upstream_groups?: readonly string[];
    region?: string | null;
  },
) {
  return (
    (!member.source_id || node.source_id === member.source_id) &&
    (!member.source_alias || node.source_alias === member.source_alias) &&
    (!member.upstream_group ||
      (node.upstream ? node.upstream.groups.get(member.upstream_group)?.ids.has(node.node_id ?? "") :
        !member.preserve_group && node.upstream_groups?.includes(member.upstream_group))) &&
    (!member.protocol || member.protocol === (node.protocol ?? node.node?.protocol)) &&
    (!member.name_contains || (node.name ?? node.node?.name ?? "").toLowerCase().includes(member.name_contains.toLowerCase())) &&
    (!member.tag || node.tags?.includes(member.tag)) &&
    (!member.region || node.region === member.region)
  );
}
