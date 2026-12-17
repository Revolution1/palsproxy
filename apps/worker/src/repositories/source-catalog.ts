import {
  safeNodeSchema,
  upstreamPoliciesSchema,
  type Source,
  type UpstreamPolicy,
  z,
} from "@palsproxy/contracts";

// Both stores query safe_nodes as an array (including json_array_length and
// per-node joins). Encode the source-wide catalogue once, inside the first
// record. Unpack before serving it so it never depends on node selection.
export const snapshotRowSchema = safeNodeSchema.extend({
  policy_catalog: upstreamPoliciesSchema.optional(),
});
type Row = z.infer<typeof snapshotRowSchema>;
export function safeSnapshot(
  rows: Source["nodes"],
  policies?: UpstreamPolicy[],
) {
  if (rows.length && policies?.length)
    return JSON.stringify([
      { ...rows[0], policy_catalog: policies },
      ...rows.slice(1),
    ]);
  return JSON.stringify(rows);
}
export function readProjection(nodes: Row[]) {
  if (!nodes[0]?.policy_catalog) return { nodes };
  const { policy_catalog, ...first } = nodes[0];
  return {
    nodes: [first, ...nodes.slice(1)],
    upstream_policies: policy_catalog,
  };
}
