import test from "node:test";
import assert from "node:assert/strict";
import { localContextNodes } from "../tools/local-input.ts";
import { recipeContext } from "../src/recipe.ts";
test("local SDK preserves optional source aliases and rejects invalid ones", () => {
  const node = {
    ref: crypto.randomUUID() + ":" + crypto.randomUUID(),
    name: "Local",
    protocol: "ss",
  };
  const input = { sdkVersion: "1", target: "clash-meta", nodes: [node] };
  assert.equal(
    Object.hasOwn(
      recipeContext(localContextNodes(input)).nodes[0],
      "source_alias",
    ),
    false,
  );
  const aliased = { ...input, nodes: [{ ...node, source_alias: "daily" }] };
  assert.equal(
    recipeContext(localContextNodes(aliased)).nodes[0].source_alias,
    "daily",
  );
  assert.throws(
    () =>
      localContextNodes({
        ...input,
        nodes: [{ ...node, source_alias: "invalid space" }],
      }),
    /invalid_local_context/,
  );
  for (const nodes of [
    [
      { ...node, source_alias: "daily" },
      {
        ...node,
        ref: node.ref.split(":")[0] + ":" + crypto.randomUUID(),
        source_alias: "work",
      },
    ],
    [
      { ...node, source_alias: "daily" },
      {
        ...node,
        ref: crypto.randomUUID() + ":" + crypto.randomUUID(),
        source_alias: "daily",
      },
    ],
  ])
    assert.throws(
      () => localContextNodes({ ...input, nodes }),
      /invalid_local_context/,
    );
  assert.deepEqual(Object.keys(localContextNodes(input)[0].node).sort(), [
    "name",
    "protocol",
  ]);
});
