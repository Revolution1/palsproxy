import type { NodeSelector, NodeMetadata } from "@palsproxy/contracts";

import { regionHint } from "./smart-routing.ts";

type SourceFacts = {
  name: string;
  metadata?: NodeMetadata;
  upstream_groups?: string[];
  observed_region?: string;
};

// Resolve against the current snapshot. Never persist a guess as an owner override.
export function sourceRegion(node: SourceFacts) {
  return regionHint({
    node,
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
