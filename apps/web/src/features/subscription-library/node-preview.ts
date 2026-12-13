import { sourceRegion, matchesNodeSelector } from "@palsproxy/subscriptions/selection";
import type { OutputInputs, Source } from "@palsproxy/contracts";

export type PreviewNode = {
  id: string;
  sourceId: string;
  sourceName: string;
  name: string;
  originalName: string;
  protocol: string | null;
  region_source?: ReturnType<typeof sourceRegion>["region_source"];
  metadata?: Source["nodes"][number]["metadata"];
  reason:
    | "excluded"
    | "included"
    | "notSelected"
    | "ruleExcluded"
    | "sourceUnavailable"
    | "selectionUnavailable"
    | "missing";
};

export type PreviewSource = Pick<
  Source,
  "id" | "name" | "status" | "distribution_paused" | "nodes"
>;

/** Safe metadata preview only. Final output still requires server authorization and admission. */
export function previewSourceNodes(
  input: OutputInputs[number],
  source: PreviewSource,
): PreviewNode[] {
  const selected = new Set(
    input.selector.mode === "fixed" ? input.selector.node_ids : [],
  );
  const present = new Set(source.nodes.map((node) => node.id));
  const missing = [...selected].filter((id) => !present.has(id));
  const rows: PreviewNode[] = source.nodes.map((node) => {
    const { region, region_source } = sourceRegion(node);
    return {
      ...(region_source ? { region_source } : {}),
      id: node.id,
      sourceId: source.id,
      sourceName: source.name,
      name: input.output_aliases?.[node.id]?.trim() || node.name,
      originalName: node.name,
      protocol: node.protocol,
      ...(region || node.metadata
        ? { metadata: { tags: [], ...node.metadata, region: region ?? null } }
        : {}),
      reason:
        source.status !== "active" || source.distribution_paused
          ? "sourceUnavailable"
          : input.selector.mode !== "fixed" &&
              input.selector.excluded_node_ids?.includes(node.id)
            ? "excluded"
            : input.selector.mode === "fixed" && !selected.has(node.id)
              ? "notSelected"
              : input.selector.mode === "rules" &&
                  !matchesNodeSelector(input.selector, node)
                ? "ruleExcluded"
                : missing.length
                  ? "selectionUnavailable"
                  : "included",
    };
  });
  for (const id of missing)
    rows.push({
      id,
      sourceId: source.id,
      sourceName: source.name,
      name: input.output_aliases?.[id]?.trim() || id,
      originalName: "",
      protocol: null,
      reason: "missing",
    });
  return rows;
}

export type NodeChange = {
  kind: "added" | "removed" | "renamed";
  node: PreviewNode;
  previousName?: string;
};

/** Compare both bindings against the same current metadata, never a historical output snapshot. */
export function subscriptionNodeChanges(
  saved: OutputInputs,
  draft: OutputInputs,
  sources: ReadonlyMap<string, PreviewSource>,
) {
  const unavailable = new Set<string>();
  const candidates = (inputs: OutputInputs) => {
    const nodes = new Map<string, PreviewNode>();
    for (const input of inputs) {
      const source = sources.get(input.source_id);
      if (!source) {
        unavailable.add(input.source_id);
        continue;
      }
      const rows = previewSourceNodes(input, source);
      if (
        source.status !== "active" ||
        source.distribution_paused ||
        rows.some((row) => row.reason === "missing")
      )
        unavailable.add(source.id);
      for (const row of rows)
        if (row.reason === "included")
          nodes.set(row.sourceId + ":" + row.id, row);
    }
    return nodes;
  };
  const before = candidates(saved),
    after = candidates(draft);
  const changes: NodeChange[] = [];
  for (const [id, node] of before) {
    const next = after.get(id);
    if (!next) changes.push({ kind: "removed", node });
    else if (node.name !== next.name)
      changes.push({ kind: "renamed", node: next, previousName: node.name });
  }
  for (const [id, node] of after)
    if (!before.has(id)) changes.push({ kind: "added", node });
  return { changes, unavailable: [...unavailable] };
}

export { subscriptionChanges } from "@palsproxy/subscriptions/changes";

/** Removing a dynamic candidate must not freeze future updates. */
export function toggleCandidate(
  input: OutputInputs[number],
  id: string,
): OutputInputs[number] {
  const selector = input.selector;
  const toggle = (ids: string[]) =>
    ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id];
  if (selector.mode === "fixed") {
    return {
      ...input,
      selector: { ...selector, node_ids: toggle(selector.node_ids) },
    };
  }
  const { excluded_node_ids = [], ...rest } = selector;
  const excluded = toggle(excluded_node_ids);
  return {
    ...input,
    selector: excluded.length ? { ...rest, excluded_node_ids: excluded } : rest,
  };
}
