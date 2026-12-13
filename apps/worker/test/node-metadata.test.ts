import test from "node:test";
import assert from "node:assert/strict";
import { nodeMetadataSchema } from "@palsproxy/contracts";
import { matchesNodeSelector } from "@palsproxy/subscriptions/selection";
import { circleFixture } from "./fixtures/circle.ts";
import { openapi } from "../src/openapi.ts";

test("labels normalize region codes, bound unique tags and require explicit custom tags", () => {
  const operation = (openapi.paths as any)["/api/v1/sources/{id}/nodes/{nodeId}/metadata"].put;
  assert.equal(operation.operationId, "updateSourceNodeMetadata");
  for (const header of ["If-Match", "Idempotency-Key"])
    assert(operation.parameters.some((parameter: any) => parameter.name === header && parameter.required));
  const metadata = nodeMetadataSchema.parse({
    region: " jp ",
    tags: [" fast "],
  });
  assert.deepEqual(metadata, { region: "JP", tags: ["fast"] });
  for (const value of [
    { region: "Japan", tags: [] },
    { region: "JP", tags: ["x", " x "] },
    { region: null, tags: ["x".repeat(33)] },
    { region: null, tags: Array.from({ length: 11 }, (_, i) => String(i)) },
  ])
    assert.equal(nodeMetadataSchema.safeParse(value).success, false);
  const selector = {
    mode: "rules" as const,
    name_contains: "",
    protocols: [],
    regions: ["JP"],
    tags: ["fast"],
  };
  const node = { id: crypto.randomUUID(), name: "Japan fast", protocol: "ss" };
  assert.equal(matchesNodeSelector(selector, node), false);
  assert.equal(matchesNodeSelector(selector, { ...node, metadata }), true);
  assert.equal(
    matchesNodeSelector(selector, {
      ...node,
      metadata: { region: "JP", tags: [] },
    }),
    false,
  );
});

test("region selectors follow upstream changes and respect overrides", () => {
  const rules = { mode: "rules" as const, protocols: [], name_contains: "", regions: ["JP"] };
  const node = { id: "n", name: "Tokyo 02", protocol: "ss" };
  const imported = { ...node, upstream_groups: ["Singapore", "Netflix"] };
  assert(matchesNodeSelector(rules, node));
  assert(!matchesNodeSelector(rules, imported));
  assert(matchesNodeSelector(rules, { ...imported, upstream_groups: ["日本"] }));
  assert(!matchesNodeSelector(rules, { ...node, upstream_groups: ["日本", "美国"] }));
  assert(matchesNodeSelector(rules, { ...imported, metadata: { region: "JP", tags: [] } }));
  assert(!matchesNodeSelector(rules, { ...imported, metadata: { region: null, tags: [] } }));
  assert(!matchesNodeSelector(rules, { ...node, observed_region: "US" }));
});

test("owner labels persist by stable identity, drive downloads, and reject stale or foreign writes", async (t) => {
  const f = await circleFixture(t, {
    runtime: true,
    origin: "http://127.0.0.1:18831",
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
  const nodes = [node("First"), node("Second")];
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Labels",
      kind: "manual",
      nodes,
    })
  ).json();
  assert.equal(source.nodes[0].metadata, undefined);
  const path = `/sources/${source.id}/nodes/${source.nodes[0].id}/metadata`;
  const metadata = { region: "JP", tags: ["fast"] };
  const headers = { "If-Match": '"1"', "Idempotency-Key": crypto.randomUUID() };
  const saved = await f.request(path, "alice", "PUT", metadata, headers);
  assert.equal(saved.status, 200, await saved.clone().text());
  assert.equal(
    (await f.request(path, "alice", "PUT", metadata, headers)).status,
    200,
  );
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        { ...metadata, region: "US" },
        { "If-Match": '"1"' },
      )
    ).status,
    409,
  );
  assert.equal(
    (await f.request(path, "bob", "PUT", metadata, { "If-Match": '"2"' }))
      .status,
    404,
  );
  const key = await f.createKey("bob");
  assert.equal(
    (await f.request(path, key.token, "PUT", metadata, { "If-Match": '"2"' }))
      .status,
    404,
  );
  let current = await (
    await f.request(`/sources/${source.id}`, "alice")
  ).json();
  assert.equal(current.revision, 2);
  assert.deepEqual(current.nodes[0].metadata, metadata);
  const subResponse = await f.request("/subscriptions", "alice", "POST", {
    name: "Regional",
    target: "clash-meta",
    inputs: [
      {
        source_id: source.id,
        required: true,
        selector: {
          mode: "rules",
          name_contains: "",
          protocols: [],
          regions: ["JP"],
          tags: ["fast"],
        },
      },
    ],
  });
  assert.equal(subResponse.status, 201, await subResponse.clone().text());
  const sub = await subResponse.json();
  assert.equal(sub.base_node_count, 1);
  const link = await (
    await f.request(`/subscriptions/${sub.id}/link`, "alice")
  ).json();
  const download = () => f.dispatch(link.url, { method: "GET", headers: {} });
  const output = await (await download()).text();
  assert.match(output, /First/);
  assert.doesNotMatch(output, /Second/);
  assert.equal(
    (
      await f.request(
        `/sources/${source.id}/nodes`,
        "alice",
        "PUT",
        { nodes: [{ ...nodes[0], name: "Renamed" }, nodes[1]] },
        { "If-Match": '"2"' },
      )
    ).status,
    200,
  );
  current = await (await f.request(`/sources/${source.id}`, "alice")).json();
  assert.equal(current.nodes[0].id, source.nodes[0].id);
  assert.deepEqual(current.nodes[0].metadata, metadata);
  assert.match(await (await download()).text(), /Renamed/);
  const allowed = await f.createKey("alice");
  assert.equal(
    (
      await f.request(
        path,
        allowed.token,
        "PUT",
        { region: null, tags: [] },
        { "If-Match": '"3"' },
      )
    ).status,
    200,
  );
  assert.equal((await download()).status, 409);
  const history = await (
    await f.request(`/sources/${source.id}/history`, "alice")
  ).json();
  assert.equal(
    history.items.filter(
      (item: any) => item.action === "source.node_metadata_updated",
    ).length,
    2,
  );
  assert.equal(
    (
      await f.request(
        `/sources/${source.id}/nodes/${crypto.randomUUID()}/metadata`,
        "alice",
        "PUT",
        metadata,
        { "If-Match": '"4"' },
      )
    ).status,
    404,
  );
  assert.equal(
    (await (await f.request(`/sources/${source.id}`, "alice")).json()).revision,
    4,
  );
});
