import { renderSurge, renderRedactedSurge } from "./surge.ts";
import type { SubscriptionTarget } from "@palsproxy/contracts";
import {
  renderMihomo,
  renderRedactedMihomo,
  type RenderNode,
} from "./render.ts";
import { renderSingBox, renderRedactedSingBox } from "./sing-box.ts";

/** SDK v1 plans use the existing reference-only IR; the subscription chooses its final encoding. */
export function renderSubscription(
  target: SubscriptionTarget,
  nodes: readonly RenderNode[],
  recipe?: unknown,
  settings?: unknown,
) {
  if (target === "surge") return renderSurge(nodes, recipe, settings);
  return target === "sing-box"
    ? renderSingBox(nodes, recipe, settings)
    : renderMihomo(nodes, recipe, settings);
}
export function renderRedactedSubscription(
  target: SubscriptionTarget,
  nodes: readonly RenderNode[],
  recipe?: unknown,
  settings?: unknown,
) {
  if (target === "surge") return renderRedactedSurge(nodes, recipe, settings);
  return target === "sing-box"
    ? renderRedactedSingBox(nodes, recipe, settings)
    : renderRedactedMihomo(nodes, recipe, settings);
}
export function configurationContent(target: SubscriptionTarget, text: string) {
  if (target === "surge") return { target, format: "conf" as const, conf: text };
  return target === "sing-box"
    ? { target, format: "json" as const, json: text }
    : { target, format: "yaml" as const, yaml: text };
}
