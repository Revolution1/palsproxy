import { useContext, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  configurationPreviewSchema,
  type SmartRouting,
  type SubscriptionInput,
  type z,
} from "@palsproxy/contracts";
import { usesDefaultGroup } from "@palsproxy/subscriptions/recipe";
import { ActorContext } from "../circle/hooks";
import { api } from "../../lib/api";

export type RoutingPreview = z.infer<typeof configurationPreviewSchema>;

// Use the same authorized preview as manual trials. Never retain a previous
// draft's candidates while waiting for a changed selection.
export function useRoutingPreview(
  id: string | undefined,
  input: SubscriptionInput,
) {
  const actor = useContext(ActorContext);
  const body = JSON.stringify({
    inputs: input.inputs,
    target: input.target,
    routing: input.routing,
  });
  const [settled, setSettled] = useState(body);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(body), 300);
    return () => clearTimeout(timer);
  }, [body]);
  const enabled =
    !!id &&
    !input.template &&
    !input.script &&
    !input.routing?.custom &&
    !!input.inputs.length &&
    body === settled;
  const query = useQuery({
    queryKey: ["circle", actor, "subscription-routing", id, settled],
    enabled,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) =>
      api("/api/v1/subscriptions/preview", configurationPreviewSchema, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: settled,
        signal,
      }),
  });
  return {
    data: enabled && !query.isError ? query.data : undefined,
    error: enabled ? query.error : null,
    retry: query.refetch,
  };
}
export function serviceCandidates(plan: RoutingPreview, key: keyof SmartRouting) {
  const groups = new Map(plan.groups.map((group) => [group.id, group.members]));
  const seen = new Set<string>(),
    refs = new Set<string>();
  function visit(id: string) {
    if (seen.has(id)) return;
    seen.add(id);
    for (const member of groups.get(id) ?? []) {
      if (member.kind === "group") visit(member.id);
      if (member.kind === "node") refs.add(member.ref);
    }
  }
  const id = ["gaming", "netflix", "disney", "youtube"].includes(key)
    ? "service-" + key
    : key;
  const fallback = !groups.has(id) && (plan.default_services?.includes(key) ?? usesDefaultGroup(plan.rules, key));
  visit(fallback ? "default" : id);
  return { fallback, nodes: plan.nodes.filter((n) => refs.has(n.ref)) };
}
