import { useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  availableUpdateSchema,
  type AvailableUpdate,
} from "@palsproxy/contracts";
import { ActorContext, circleQueryOptions } from "./hooks";

export function useAvailableUpdate(enabled = true) {
  const actor = useContext(ActorContext);
  return useQuery({
    ...circleQueryOptions(
      actor,
      "/admin/site-upgrade/available",
      availableUpdateSchema,
    ),
    // Ordinary subscription edits invalidate circle queries, not release discovery.
    queryKey: ["available-update", actor],
    enabled,
    retry: false,
    staleTime: 5 * 60_000,
    refetchInterval: 15 * 60_000,
  });
}

export function updateVersion(data?: AvailableUpdate) {
  if (data?.source === "upstream") return data.version;
  if (data?.source === "recommended" && data.target) {
    if (data.status === "upgrade") return data.target.panel.version;
    if (data.status === "agentUpdate") return data.target.agent.version;
  }
  return null;
}
