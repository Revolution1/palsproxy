import { useContext } from "react";
import { useQueries } from "@tanstack/react-query";
import { sourceSchema } from "@palsproxy/contracts";
import { ActorContext, circleQueryOptions } from "../circle/hooks";

/** Share actor-scoped source metadata with selectors, summaries and preview consumers. */
export function useSubscriptionSources(ids: readonly string[]) {
  const actor = useContext(ActorContext);
  return useQueries({
    queries: ids.map((id) =>
      circleQueryOptions(actor, "/sources/" + id, sourceSchema),
    ),
  });
}
