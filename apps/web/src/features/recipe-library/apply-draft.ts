import type { SubscriptionInput } from "@palsproxy/contracts";

/** Replace only the selected stage; never carry parameters across different versions. */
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
    template: saved.template ?? null,
    script: saved.script ?? null,
    [asset.kind]: binding,
  };
}
