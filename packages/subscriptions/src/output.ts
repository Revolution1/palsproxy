import { listProtocol } from "./list-compatibility.ts";
import { renderNodeList } from "./node-list.ts";
import { renderSurge, renderRedactedSurge } from "./surge.ts";
import {
  isNodeListTarget,
  subscriptionFormat,
  type RecipePlan,
  type SubscriptionTarget,
} from "@palsproxy/contracts";
import {
  renderMihomo,
  renderRedactedMihomo,
  type RenderNode,
} from "./render.ts";
import { renderSingBox, renderRedactedSingBox } from "./sing-box.ts";

const surgeProtocols = new Set([
  "ss",
  "http",
  "socks",
  "vmess",
  "trojan",
  "anytls",
  "hysteria2",
]);

/** Protocol support only. Renderers still reject unsupported transport and settings. */
export function supportsNodeProtocol(
  target: SubscriptionTarget,
  protocol: RenderNode["node"]["protocol"],
) {
  if (isNodeListTarget(target)) return listProtocol(target, protocol);
  switch (target) {
    case "clash-meta":
      return protocol !== "naive";
    case "sing-box":
      return protocol !== "mieru";
    case "surge-mac":
    case "surge":
      return surgeProtocols.has(protocol);
  }
}

/** SDK v1 plans use the existing reference-only IR; the subscription chooses its final encoding. */
export function renderSubscription(
  target: SubscriptionTarget,
  nodes: readonly RenderNode[],
  recipe?: unknown,
  settings?: unknown,
) {
  if (isNodeListTarget(target)) return renderNodeList(target, nodes, recipe);
  if (target === "surge" || target === "surge-mac")
    return renderSurge(nodes, recipe, settings);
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
  onList?: (count: number) => void,
) {
  if (isNodeListTarget(target))
    return renderNodeList(target, nodes, recipe, true, onList);
  if (target === "surge" || target === "surge-mac")
    return renderRedactedSurge(nodes, recipe, settings, onPlan);
  return target === "sing-box"
    ? renderRedactedSingBox(nodes, recipe, settings, onPlan)
    : renderRedactedMihomo(nodes, recipe, settings, onPlan);
}
export function configurationContent(target: SubscriptionTarget, text: string) {
  const format = subscriptionFormat(target);
  switch (format) {
    case "conf":
      return { target, format, conf: text };
    case "json":
      return { target, format, json: text };
    case "yaml":
      return { target, format, yaml: text };
    case "txt":
      return { target, format, text };
  }
}

export { prepareRoutedRecipe } from "./recipe-restrictions.ts";
export { incompatibleNodeOption } from "./transport.ts";
