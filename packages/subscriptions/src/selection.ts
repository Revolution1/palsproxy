import type { NodeSelector, NodeMetadata } from "@palsproxy/contracts";

/** Select original source metadata before output aliases, scripts or templates. */
export function matchesNodeSelector(
  selector: NodeSelector,
  node: { id: string; name: string; protocol: string; metadata?: NodeMetadata },
): boolean {
  if (selector.mode === "all") return true;
  if (selector.mode === "fixed") return selector.node_ids.includes(node.id);
  return (
    (!selector.regions?.length ||
      (!!node.metadata?.region &&
        selector.regions.includes(node.metadata.region))) &&
    (!selector.tags?.length ||
      selector.tags.some((tag) => node.metadata?.tags.includes(tag))) &&
    (!selector.protocols.length ||
      selector.protocols.some((p) => p === node.protocol)) &&
    node.name
      .toLowerCase()
      .includes(selector.name_contains.trim().toLowerCase())
  );
}
