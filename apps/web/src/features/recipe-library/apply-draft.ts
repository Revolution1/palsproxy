import type { SubscriptionInput } from "@palsproxy/contracts";

/** Replace the active plan; never carry parameters across different versions. */
export function assetApplicationDraft(
  saved: SubscriptionInput,
  asset: { id: string; version: number; kind: "template" | "script" },
): SubscriptionInput {
  const previous = saved[asset.kind];
  const binding =
    previous?.recipe_id === asset.id && previous.version === asset.version
      ? previous
      : { recipe_id: asset.id, version: asset.version, params: {} };
  return {
    name: saved.name,
    target: saved.target,
    inputs: saved.inputs,
    template: null,
    routing: saved.routing?.custom && binding !== previous ? { ...saved.routing, custom: undefined } : saved.routing,
    script: null,
    [asset.kind]: binding,
  };
}
