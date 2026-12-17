import test from "node:test";
import assert from "node:assert/strict";
import { outputInputsSchema } from "@palsproxy/contracts";
import { circleFixture } from "./fixtures/circle.ts";

test("output aliases validate bounded stable IDs and preserve legacy inputs", () => {
  const input = {
    source_id: crypto.randomUUID(),
    required: false,
    selector: { mode: "all" },
  };
  assert.deepEqual(outputInputsSchema.parse([input]), [input]);
  for (const aliases of [
    { invalid: "Alias" },
    { [crypto.randomUUID()]: " " },
    { [crypto.randomUUID()]: "a".repeat(81) },
    Object.fromEntries(
      Array.from({ length: 501 }, () => [crypto.randomUUID(), "A"]),
    ),
  ]) {
    assert.equal(
      outputInputsSchema.safeParse([{ ...input, output_aliases: aliases }])
        .success,
      false,
    );
  }
});

test("aliases persist through create/copy, affect output and never modify source or selection", async (t) => {
  const f = await circleFixture(t, {
    runtime: true,
    origin: "http://127.0.0.1:18825",
    ipMode: "local",
  });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Alias source",
      kind: "manual",
      nodes: ["Original A", "Original B"].map((name) => ({
        name,
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic-" + name,
      })),
    })
  ).json();
  const input = {
    name: "Aliases",
    target: "clash-meta",
    inputs: [
      {
        source_id: source.id,
        required: true,
        selector: { mode: "fixed", node_ids: [source.nodes[0].id] },
        output_aliases: {
          [source.nodes[0].id]: " My label ",
          [source.nodes[1].id]: "Not selected",
          [crypto.randomUUID()]: "Unavailable",
        },
      },
    ],
  };
  const created = await f.request("/subscriptions", "alice", "POST", input);
  assert.equal(created.status, 201, await created.clone().text());
  const sub = await created.json();
  assert.equal(sub.inputs[0].output_aliases[source.nodes[0].id], "My label");
  assert.equal(sub.base_node_count, 1);
  const path = "/subscriptions/" + sub.id;
  const link = await (await f.request(path + "/link", "alice")).json();
  const download = async () => {
    const response = await f.dispatch(link.url, { method: "GET", headers: {} });
    assert.equal(response.status, 200);
    return response.text();
  };
  const output = await download();
  assert.match(output, /My label/);
  assert.doesNotMatch(output, /Not selected|Unavailable|name: .*Original A/);
  assert.deepEqual(
    (await (await f.request("/sources/" + source.id, "alice")).json()).nodes,
    source.nodes,
  );
  const copied = await f.request(
    path + "/clone",
    "alice",
    "POST",
    { name: "Copy" },
    { "If-Match": '"1"' },
  );
  assert.equal(copied.status, 201);
  assert.deepEqual((await copied.json()).inputs, sub.inputs);
  const { output_aliases, ...binding } = sub.inputs[0];
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        { ...input, inputs: [binding] },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  assert.match(await download(), /Original A/);
  assert.equal((await f.request(path, "bob")).status, 404);
});
