import type { RecipePlan } from "@palsproxy/contracts";
import { recipeNodeRef } from "./recipe.ts";
import type { RenderNode } from "./render.ts";
import { RenderError } from "./render-error.ts";

export type RenderOptions = {
  dns?: import("@palsproxy/contracts").ClientDns;
  appendNodeId?: boolean;
  onPlan?: (plan: RecipePlan) => void;
  onList?: (count: number) => void;
};

// FNV-1a is a display hint only. Authorization and routing still use the full ref.
function shortId(ref: string) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < ref.length; i++)
    hash = Math.imul(hash ^ ref.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function lineLabel(text: string) {
  return text
    .replace(/[,=#;"\\\u0000-\u001f\u007f\u0085\u2028\u2029]/gu, " ")
    .trim()
    .replace(/^(?:\/\/|!)+/, "")
    .trim();
}

function withSuffix(base: string, suffix: string) {
  return base.slice(0, 80 - suffix.length).replace(/[\ud800-\udbff]$/, "").trimEnd() + suffix;
}

// Resolve collisions after recipe renames and format-specific cleaning. Reserve
// actual labels first so a generated "(2)" never takes another node's name.
export function exportNodeNames(
  nodes: readonly RenderNode[],
  appendId: boolean | undefined,
  clean: (name: string) => string,
  groups?: Iterable<string>,
) {
  const used = new Set<string>();
  if (groups) {
    for (const name of [
      "DIRECT", "REJECT", "REJECT-DROP", "REJECT-TINYGIF", "REJECT-NO-DROP",
      "REJECT-200", "REJECT-IMG", "REJECT-VIDEO", "PASS", "GLOBAL", "COMPATIBLE",
      "PROXY", "SYSTEM", "mixed-in", ...groups,
    ]) used.add(name.toLowerCase());
  }
  const buckets = new Map<string, string[]>();
  const names = new Map<string, string>();
  for (const item of nodes) {
    const ref = recipeNodeRef(item);
    if (names.has(ref)) throw new RenderError("duplicate_node_reference");
    const label = clean(item.node.name) || "Node";
    const base = appendId ? withSuffix(label, " [" + shortId(ref) + "]") : label;
    names.set(ref, base);
    const key = base.toLowerCase();
    const refs = buckets.get(key);
    if (refs) refs.push(ref);
    else buckets.set(key, [ref]);
  }
  for (const [key, refs] of buckets) {
    if (refs.length === 1 && !used.has(key)) continue;
    let next = 2;
    for (const ref of refs.sort().slice(used.has(key) ? 0 : 1)) {
      const base = names.get(ref)!;
      let candidate: string;
      do {
        candidate = withSuffix(base, " (" + next++ + ")");
      } while (used.has(candidate.toLowerCase()) || buckets.has(candidate.toLowerCase()));
      used.add(candidate.toLowerCase());
      names.set(ref, candidate);
    }
  }
  return names;
}
