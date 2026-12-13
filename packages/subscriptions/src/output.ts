import { renderSurge, renderRedactedSurge } from "./surge.ts";
import type { RecipePlan, SubscriptionTarget } from "@palsproxy/contracts";
import {
  renderMihomo,
  renderRedactedMihomo,
  type RenderNode,
} from "./render.ts";
import { renderSingBox, renderRedactedSingBox } from "./sing-box.ts";

const surgeProtocols = new Set(["ss", "http", "socks", "vmess", "trojan", "anytls", "hysteria2"]);

/** Protocol support only. Renderers still reject unsupported transport and settings. */
export function supportsNodeProtocol(target: SubscriptionTarget, protocol: RenderNode["node"]["protocol"]) {
  switch (target) {
    case "clash-meta": return protocol !== "naive";
    case "sing-box": return protocol !== "mieru";
    case "surge": return surgeProtocols.has(protocol);
  }
}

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
  onPlan?: (plan: RecipePlan) => void,
) {
  if (target === "surge") return renderRedactedSurge(nodes, recipe, settings, onPlan);
  return target === "sing-box"
    ? renderRedactedSingBox(nodes, recipe, settings, onPlan)
    : renderRedactedMihomo(nodes, recipe, settings, onPlan);
}
export function configurationContent(target: SubscriptionTarget, text: string) {
  if (target === "surge") return { target, format: "conf" as const, conf: text };
  return target === "sing-box"
    ? { target, format: "json" as const, json: text }
    : { target, format: "yaml" as const, yaml: text };
}

export { prepareRoutedRecipe } from "./recipe-restrictions.ts";
export { incompatibleNodeOption } from "./transport.ts";
