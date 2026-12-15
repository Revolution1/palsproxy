import { type NodeListTarget } from "@palsproxy/contracts";
import { prepareRecipe } from "./recipe.ts";
import {
  redactRenderNodes,
  renderInputSchema,
  RenderError,
  type RenderNode,
} from "./render.ts";
import { listOption, listProtocol } from "./list-compatibility.ts";
import { clientLine } from "./client-lines.ts";
import { clientObject } from "./client-objects.ts";
import { base64Text, nodeURI } from "./uri-output.ts";

type Target = NodeListTarget | "auto";
// Only use a label suffix for actual collisions. Keep the same names in previews and downloads.
function uniqueLabels(nodes: readonly RenderNode[], line: boolean) {
  const used = new Set<string>();
  const nextSuffix = new Map<string, number>();
  return nodes.map(({ node }, i) => {
    const raw = line
      ? node.name
          .replace(/[,=\[\]#;"\\\u0000-\u001f\u007f\u0085\u2028\u2029]/gu, " ")
          .trim()
      : node.name;
    const base = raw || "Node " + (i + 1);
    let name = base;
    let suffix = nextSuffix.get(base) ?? 2;
    while (used.has(name)) {
      const tail = " (" + suffix++ + ")";
      name =
        base.slice(0, 80 - tail.length).replace(/[\ud800-\udbff]$/, "") + tail;
    }
    nextSuffix.set(base, suffix);
    used.add(name);
    return name;
  });
}

export function renderNodeList(
  target: Target,
  input: readonly RenderNode[],
  recipe?: unknown,
  redacted = false,
  onCount?: (count: number) => void,
) {
  const parsed = renderInputSchema.safeParse(input);
  if (!parsed.success)
    throw new RenderError(
      input.length ? "invalid_render_input" : "subscription_empty",
    );
  const selected =
    recipe === undefined
      ? parsed.data
      : prepareRecipe(parsed.data, recipe).nodes;
  for (const item of selected) {
    if (
      item.blocked_hostnames?.length ||
      !listProtocol(target, item.node.protocol) ||
      listOption(target, item.node)
    )
      throw new RenderError("incompatible_node_list");
  }
  const nodes = redacted ? redactRenderNodes(selected) : selected;
  const names = uniqueLabels(
    nodes,
    ["loon", "surfboard", "quantumult-x"].includes(target),
  );
  const uri = target === "uri" || target === "auto" || target === "v2ray";
  const encoded = target === "auto" || target === "v2ray";
  const rows: string[] = [];
  let size = 0;
  for (const [i, { node }] of nodes.entries()) {
    const name = names[i];
    let row: string;
    if (uri) row = nodeURI(node, name);
    else if (
      target === "loon" ||
      target === "surfboard" ||
      target === "quantumult-x"
    )
      row = clientLine(target, node, name);
    else
      row =
        (target === "json" ? "" : "  - ") +
        JSON.stringify(clientObject(target, node, name));
    size += new TextEncoder().encode(row).length + (i ? 1 : 0);
    if (size > 1048576) throw new RenderError("render_too_large");
    rows.push(row);
  }
  const text = encoded
    ? base64Text(rows.join("\n"))
    : target === "json"
      ? "[" + rows.join(",") + "]"
      : (target === "egern" || target === "stash" || target === "shadowrocket"
          ? "proxies:\n"
          : "") + rows.join("\n");
  if (new TextEncoder().encode(text).length > 1048576)
    throw new RenderError("render_too_large");
  onCount?.(nodes.length);
  return text;
}
