export default async function build(context) {
  const nodes = context.nodes.filter((node) => node.protocol === "ss");
  return {
    sdk_version: "1",
    target: "clash-meta",
    nodes: nodes.map((node) => ({ ref: node.ref })),
    groups: [
      {
        id: "daily",
        name: "Daily",
        type: "select",
        members: nodes.map((node) => ({ kind: "node", ref: node.ref })),
      },
    ],
    rules: [{ type: "MATCH", policy: { kind: "group", id: "daily" } }],
  };
}
