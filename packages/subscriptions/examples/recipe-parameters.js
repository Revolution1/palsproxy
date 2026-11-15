// Local parameterized example. Parameter upload/binding is not enabled yet.
export default function build(ctx) {
  const nodes = ctx.nodes
    .filter((node) => node.protocol === ctx.params.protocol)
    .slice(0, ctx.params.limit);
  if (!nodes.length) throw new Error("No matching candidates");
  return {
    sdk_version: "1",
    target: "clash-meta",
    nodes: nodes.map((node) => ({ ref: node.ref })),
    groups: [{
      id: "main", name: ctx.params.groupName, type: "select",
      members: nodes.map((node) => ({ kind: "node", ref: node.ref })),
    }],
    rules: [{ type: "MATCH", policy: { kind: "group", id: "main" } }],
  };
}
