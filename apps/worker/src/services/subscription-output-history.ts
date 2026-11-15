import { z } from "@palsproxy/contracts";
import { recipeContext } from "@palsproxy/subscriptions/recipe";
import type { RenderNode } from "@palsproxy/subscriptions/render";

// Only identity and display labels are persisted, encrypted; never connection fields.
export const outputNodesSchema = z.array(
  z
    .object({ ref: z.string(), name: z.string(), protocol: z.string() })
    .strict(),
);
export type OutputNode = z.infer<typeof outputNodesSchema>[number];
export function outputNodeSnapshot(nodes: readonly RenderNode[]): OutputNode[] {
  return outputNodesSchema.parse(recipeContext(nodes).nodes.map(({ref,name,protocol})=>({ref,name,protocol})));
}
export function compareOutputNodes(
  before: readonly OutputNode[],
  after: readonly OutputNode[],
) {
  const old = new Map(before.map((node) => [node.ref, node]));
  const next = new Map(after.map((node) => [node.ref, node]));
  return {
    added: after.filter((node) => !old.has(node.ref)).length,
    removed: before.filter((node) => !next.has(node.ref)).length,
    renamed: after.filter(
      (node) => old.has(node.ref) && old.get(node.ref)!.name !== node.name,
    ).length,
  };
}
