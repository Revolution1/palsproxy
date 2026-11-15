import test from "node:test";
import assert from "node:assert/strict";
import { nodeSelectorSchema } from "@palsproxy/contracts";
import { matchesNodeSelector } from "@palsproxy/subscriptions/selection";
import { circleFixture } from "./fixtures/circle.ts";

test("node rules are bounded literal AND conditions with protocol OR and empty defaults", () => {
  const node = { id: crypto.randomUUID(), name: "Tokyo [01]", protocol: "ss" };
  const rules = nodeSelectorSchema.parse({
    mode: "rules",
    name_contains: " TOKYO ",
  });
  assert.equal(rules.mode, "rules");
  assert.equal(matchesNodeSelector(rules, node), true);
  assert.equal(
    matchesNodeSelector({ ...rules, protocols: ["trojan"] }, node),
    false,
  );
  assert.equal(
    matchesNodeSelector({ ...rules, protocols: ["trojan", "ss"] }, node),
    true,
  );
  assert.equal(
    matchesNodeSelector({ ...rules, name_contains: ".*" }, node),
    false,
  );
  assert.equal(
    matchesNodeSelector(nodeSelectorSchema.parse({ mode: "rules" }), node),
    true,
  );
  for (const invalid of [
    { name_contains: "x".repeat(81) },
    { protocols: ["ss", "ss"] },
    { protocols: ["invalid"] },
    { regexp: ".*" },
  ])
    assert.equal(
      nodeSelectorSchema.safeParse({ mode: "rules", ...invalid }).success,
      false,
    );
});

test("rules persist, follow new matching nodes, retain links and enforce required empty selection", async (t) => {
  const f = await circleFixture(t, {
    runtime: true,
    origin: "http://127.0.0.1:18829",
    ipMode: "local",
  });
  const node = (name: string) => ({
    name,
    protocol: "ss",
    server: "example.invalid",
    port: 443,
    cipher: "aes-128-gcm",
    password: "synthetic-" + name,
  });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Rules source",
      kind: "manual",
      nodes: [node("Tokyo 01"), node("London 01")],
    })
  ).json();
  const input = {
    name: "Rules",
    target: "clash-meta",
    inputs: [
      {
        source_id: source.id,
        required: true,
        selector: { mode: "rules", name_contains: "tokyo", protocols: ["ss"] },
        output_aliases: { [source.nodes[0].id]: "Home" },
      },
    ],
  };
  const response = await f.request("/subscriptions", "alice", "POST", input);
  assert.equal(response.status, 201, await response.clone().text());
  const sub = await response.json();
  assert.equal(sub.base_node_count, 1);
  assert.deepEqual(sub.inputs[0].selector, input.inputs[0].selector);
  const path = "/subscriptions/" + sub.id;
  const link = await (await f.request(path + "/link", "alice")).json();
  const download = async () => {
    const r = await f.dispatch(link.url, { method: "GET", headers: {} });
    assert.equal(r.status, 200);
    return r.text();
  };
  assert.match(await download(), /Home/);
  assert.doesNotMatch(await download(), /London/);
  const added = await f.request(
    "/sources/" + source.id + "/nodes",
    "alice",
    "POST",
    { node: node("Tokyo 02") },
    { "If-Match": '"1"' },
  );
  assert.equal(added.status, 201, await added.clone().text());
  assert.match(await download(), /Tokyo 02/);
  const copied = await f.request(
    path + "/clone",
    "alice",
    "POST",
    { name: "Rules copy" },
    { "If-Match": '"1"' },
  );
  assert.equal(copied.status, 201);
  assert.deepEqual(
    (await copied.json()).inputs[0].selector,
    input.inputs[0].selector,
  );
  const failed = await f.request(
    path,
    "alice",
    "PUT",
    {
      ...input,
      inputs: [
        {
          ...input.inputs[0],
          selector: { mode: "rules", name_contains: "absent", protocols: [] },
        },
      ],
    },
    { "If-Match": '"1"' },
  );
  assert.equal(failed.status, 409);
  assert.equal(
    (await failed.json()).error.code,
    "subscription_required_source",
  );
  assert.equal((await (await f.request(path, "alice")).json()).revision, 1);
  assert.match(await download(), /Home/);
  const impact = await (
    await f.request(
      `/sources/${source.id}/nodes/${source.nodes[1].id}/impact`,
      "alice",
    )
  ).json();
  assert.equal(impact.all_subscriptions, 2);
  assert.equal((await f.request(path, "bob")).status, 404);
});
