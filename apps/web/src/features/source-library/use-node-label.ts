import { useQueries } from "@tanstack/react-query";
import { useContext } from "react";
import { nodesResponseSchema, type Source } from "@palsproxy/contracts";
import { ActorContext, circleQueryOptions } from "../circle/hooks";
import { nodeEndpoint, nodeProtocolLabel } from "../machine-library/node-protocol";
import { sourceProtocolLabels } from "../../lib/protocols";

// The source summary deliberately omits connection data. Only the machine
// owner can enrich it from the separately authorized machine query.
export function useNodeLabel(source?: Source) {
  const describe = useNodeDescriptions([source]);
  return (node: Source["nodes"][number]) => describe(node.id, node.protocol);
}

export function useNodeDescriptions(sources: (Source | undefined)[]) {
  const actor = useContext(ActorContext);
  const ids = [...new Set(sources.flatMap(source =>
    source?.owner_id === actor && source.kind === "managed" && source.managed_machine_id
      ? [source.managed_machine_id] : []))];
  const queries = useQueries({
    queries: ids.map(id => ({
      ...circleQueryOptions(actor, "/machines/" + id + "/nodes?status=active", nodesResponseSchema),
      staleTime: 30000,
    })),
  });
  const settings = new Map(queries.flatMap((query, i) =>
    !query.isError && query.data?.machine_id === ids[i]
      ? query.data.items.map(item => [item.node_id, item.settings] as const) : []));
  return (id: string, protocol: string | null) => {
    if (!protocol) return "—";
    const config = settings.get(id);
    return config ? nodeProtocolLabel(config) + " · " + nodeEndpoint(config)
      : sourceProtocolLabels[protocol as keyof typeof sourceProtocolLabels] ?? protocol;
  };
}
