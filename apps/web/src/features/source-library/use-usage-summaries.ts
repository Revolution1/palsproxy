import { useContext } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  sourceUsageBatchResponseSchema,
  type Source,
} from "@palsproxy/contracts";
import { api, ApiError } from "../../lib/api";
import { ActorContext } from "../circle/hooks";

export function useUsageSummaries(sources: Source[]) {
  const actor = useContext(ActorContext);
  const client = useQueryClient();
  const references = sources.map(({ id, revision }) => ({ id, revision }));
  return useQuery({
    queryKey: ["circle", actor, "source-usage-summaries", references],
    enabled: references.length > 0,
    retry: false,
    queryFn: async ({ signal }) => {
      try {
        return await api(
          "/api/v1/source-usage/summaries",
          sourceUsageBatchResponseSchema,
          {
            signal,
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sources: references }),
          },
        );
      } catch (error) {
        if (error instanceof ApiError && error.code === "revision_conflict")
          await client.invalidateQueries({
            queryKey: ["circle", actor, "/sources?view=shared"],
          });
        throw error;
      }
    },
  });
}
