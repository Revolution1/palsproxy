import type { OutputInputs, SubscriptionInput } from "@palsproxy/contracts";

function sameValues(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((value) => b.includes(value));
}
function sameBinding(a: OutputInputs[number], b: OutputInputs[number]) {
  const aliases = new Set([
    ...Object.keys(a.output_aliases ?? {}),
    ...Object.keys(b.output_aliases ?? {}),
  ]);
  return (
    a.required === b.required &&
    a.source_alias === b.source_alias &&
    a.selector.mode === b.selector.mode &&
    (a.selector.mode === "fixed" || b.selector.mode === "fixed" ||
      sameValues(a.selector.excluded_node_ids ?? [], b.selector.excluded_node_ids ?? [])) &&
    (a.selector.mode !== "fixed" ||
      b.selector.mode !== "fixed" ||
      sameValues(a.selector.node_ids, b.selector.node_ids)) &&
    (a.selector.mode !== "rules" ||
      b.selector.mode !== "rules" ||
      (a.selector.name_contains.trim().toLowerCase() ===
        b.selector.name_contains.trim().toLowerCase() &&
        sameValues(a.selector.protocols, b.selector.protocols) &&
        sameValues(a.selector.regions ?? [], b.selector.regions ?? []) &&
        sameValues(a.selector.tags ?? [], b.selector.tags ?? []))) &&
    [...aliases].every(
      (id) =>
        (a.output_aliases?.[id] ?? "").trim() ===
        (b.output_aliases?.[id] ?? "").trim(),
    )
  );
}

function sameParameters(
  a: Record<string, string | number | boolean | string[]> = {},
  b: Record<string, string | number | boolean | string[]> = {},
) {
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((key) => Object.hasOwn(b, key) && JSON.stringify(a[key]) === JSON.stringify(b[key]))
  );
}

export function subscriptionChanges(
  saved: SubscriptionInput,
  draft: SubscriptionInput,
) {
  const before = new Map(saved.inputs.map((input) => [input.source_id, input]));
  const after = new Map(draft.inputs.map((input) => [input.source_id, input]));
  return {
    added: draft.inputs
      .filter((input) => !before.has(input.source_id))
      .map((input) => input.source_id),
    removed: saved.inputs
      .filter((input) => !after.has(input.source_id))
      .map((input) => input.source_id),
    changed: draft.inputs
      .filter(
        (input) =>
          before.has(input.source_id) &&
          !sameBinding(before.get(input.source_id)!, input),
      )
      .map((input) => input.source_id),
    order:
      sameValues([...before.keys()], [...after.keys()]) &&
      saved.inputs.some(
        (input, index) => input.source_id !== draft.inputs[index]?.source_id,
      ),
    name: saved.name.trim() !== draft.name.trim(),
    target: saved.target !== draft.target,
    parameters:
      !sameParameters(saved.routing, draft.routing) ||
      !sameParameters(saved.template?.params, draft.template?.params) ||
      !sameParameters(saved.script?.params, draft.script?.params),
    template:
      (saved.template?.recipe_id ?? null) !==
        (draft.template?.recipe_id ?? null) ||
      (saved.template?.version ?? null) !== (draft.template?.version ?? null) ||
      (saved.script?.recipe_id ?? null) !== (draft.script?.recipe_id ?? null) ||
      (saved.script?.version ?? null) !== (draft.script?.version ?? null),
  };
}
