import { type RenderOptions } from "./export-names.ts";
import { renderNodeList } from "./node-list.ts";
import { renderSurge, renderRedactedSurge } from "./surge.ts";
import {
  isNodeListTarget,
  subscriptionFormat,
  type SubscriptionTarget,
} from "@palsproxy/contracts";
import {
  renderMihomo,
  renderRedactedMihomo,
  type RenderNode,
} from "./render.ts";
import { renderSingBox, renderRedactedSingBox } from "./sing-box.ts";

export { supportsNodeProtocol } from "./selection.ts";
/** SDK v1 plans use the existing reference-only IR; the subscription chooses its final encoding. */
export function renderSubscription(
  target: SubscriptionTarget,
  nodes: readonly RenderNode[],
  recipe?: unknown,
  settings?: unknown,
  output: RenderOptions = {},
) {
  if (isNodeListTarget(target)) return renderNodeList(target, nodes, recipe, false, output);
  if (target === "surge" || target === "surge-mac")
    return renderSurge(nodes, recipe, settings, output);
  return target === "sing-box"
    ? renderSingBox(nodes, recipe, settings, output)
    : renderMihomo(nodes, recipe, settings, output);
}
export function renderRedactedSubscription(
  target: SubscriptionTarget,
  nodes: readonly RenderNode[],
  recipe?: unknown,
  settings?: unknown,
  output: RenderOptions = {},
) {
  if (isNodeListTarget(target))
    return renderNodeList(target, nodes, recipe, true, output);
  if (target === "surge" || target === "surge-mac")
    return renderRedactedSurge(nodes, recipe, settings, output);
  return target === "sing-box"
    ? renderRedactedSingBox(nodes, recipe, settings, output)
    : renderRedactedMihomo(nodes, recipe, settings, output);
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
