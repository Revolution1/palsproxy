import test from "node:test";
import assert from "node:assert/strict";
import { nodeMetadataSchema, type Source } from "@palsproxy/contracts";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { addEntryRegions, countryDatabaseVersion } from "../src/geoip/index.ts";
import { unseal } from "../src/crypto/secrets.ts";
import { snapshotContent } from "../src/services/source-content.ts";
import { matchesNodeSelector, sourceRegion } from "@palsproxy/subscriptions/selection";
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

test("country labels distinguish regions, routes, notices and bandwidth", () => {
  for (const [name, expected] of [
    ["专线 02 · 马来西亚", "MY"], ["KUL-01", "MY"], ["高速 2x-阿根廷", "AR"],
    ["🇦🇷 Buenos Aires", "AR"], ["印度尼西亚", "ID"], ["臺北 TPE", "TW"],
    ["HND 02", "JP"], ["英国 1 GB", "GB"], ["新加坡 10 GB", "SG"],
    ["CN2 GIA LAX", "US"], ["Tokyo in Japan", "JP"], ["My London", "GB"],
    ["剩余流量：100.5 GB", undefined], ["500GB", undefined],
    ["🇭🇰 → SG", undefined], ["🌐example.invalid", undefined],
  ] as const) assert.equal(sourceRegion({ name }).region, expected, name);
  const fallback = { name: "Edge", ip_region: "DE" };
  assert.deepEqual(sourceRegion(fallback), { region: "DE", region_source: "geoip" });
  assert.equal(sourceRegion({ ...fallback, name: "SG" }).region, "SG");
  assert.equal(sourceRegion({ ...fallback, observed_region: "JP" }).region, "JP");
  assert.equal(sourceRegion({ ...fallback, upstream_groups: ["KUL"] }).region, "MY");
  assert.equal(sourceRegion({ ...fallback, metadata: { region: "TW", tags: [] } }).region, "TW");
  assert.equal(sourceRegion({ ...fallback, upstream_groups: ["JP", "US"] }).region, undefined);
  assert.equal(sourceRegion({ ...fallback, name: "HK → SG" }).region, undefined);
});

test("offline country lookup only enriches unlabelled public addresses, before output aliases", async t => {
  // Synthetic bytes for a local table lookup only. No socket or DNS request.
  const server = Uint8Array.from({ length: 4 }, (_, i) => 32 + i).join(".");
  const skipped = ["example.invalid", "192.0.2.1", "2001:db8::1", "::1", server, server, server];
  const rows = skipped.map((_, i) => ({
    id: crypto.randomUUID(), protocol: "ss" as const, name: ["Tokyo", "HK → SG", "剩余流量: 1 GB"][i - 4] ?? "Edge",
  }));
  let reads = 0;
  const missing = async () => { reads++; throw new Error("cannot load module"); };
  const skippedRows = [...rows, { ...rows[0], id: crypto.randomUUID() }];
  await addEntryRegions(skippedRows, [...skipped, "2001:db8:1::1"].map(server => ({ server })), {nodes: []}, missing);
  assert.equal(reads, 0);
  assert.equal(await addEntryRegions([rows[0]], [{ server }], { nodes: [] }, missing), undefined);
  assert.equal(reads, 1);
  assert.equal(sourceRegion(rows[0]).region, undefined);
  const f = await circleFixture(t, { runtime: true });
  const created = await f.request("/sources", "alice", "POST", {
    name: "Unlabelled", kind: "manual",
    nodes: [{ name: "Edge", protocol: "ss", server, port: 443, cipher: "aes-128-gcm", password: "synthetic" }],
  });
  assert.equal(created.status, 201);
  const source = await created.json();
  const [node] = source.nodes;
  assert.match(node.ip_region ?? "", /^[A-Z]{2}$/);
  assert(!("server" in node) && !("geoip" in source));
  const snapshot = await f.db.prepare("SELECT sealed_nodes,safe_nodes FROM source_snapshots WHERE id=?")
    .bind(source.snapshot_id).first<{ sealed_nodes: string; safe_nodes: string }>();
  assert(snapshot && !snapshot.safe_nodes.includes(server) && !snapshot.safe_nodes.includes(countryDatabaseVersion));
  const stored = snapshotContent(await unseal(f.env.DATA_ENCRYPTION_KEY, snapshot.sealed_nodes,
    JSON.stringify(["source", source.id, source.snapshot_id])));
  assert.equal(stored.geoip?.version, countryDatabaseVersion);
  const reuse: Source["nodes"] = [{ id: node.id, name: "Renamed", protocol: "ss" }];
  await addEntryRegions(reuse, [{ server }], stored, missing);
  assert.equal(reads, 1);
  assert.equal(reuse[0].ip_region, node.ip_region);
  const preview = await f.request("/subscriptions/preview", "alice", "POST", {
    target: "clash-meta", inputs: [{
      source_id: source.id, required: true, selector: { mode: "rules", regions: [node.ip_region] },
      output_aliases: { [node.id]: node.ip_region === "TW" ? "Tokyo" : "Taipei" },
    }],
  });
  assert.equal(preview.status, 200);
  const output = await preview.json();
  assert.equal(output.nodes[0].region, node.ip_region);
  assert.equal(output.nodes[0].region_source, "geoip");
  assert(!JSON.stringify(output).includes(server));
});

test("IPv4 snapshot hits survive reordering and invalidate on address or database changes", async () => {
  const bytes = await readFile(new URL("../src/geoip/server-country-ipv4.bin", import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), countryDatabaseVersion);
  const address = (index: number) => Uint8Array.of(32, 33, 34, index).join(".");
  const nodes = [1, 2, 1].map(i => ({ server: address(i) }));
  const row = (name = "Edge"): Source["nodes"][number] => ({ id: crypto.randomUUID(), protocol: "ss", name });
  let loads = 0, queries = 0;
  const load = async () => {
    loads++;
    return { get(ip: string) {
      queries++;
      return ip === address(2) ? null : { country: { iso_code: ip === address(1) ? "JP" : "SG" } };
    }};
  };
  const rows = nodes.map(() => row());
  const geoip = await addEntryRegions(rows, nodes, { nodes: [] }, load);
  assert(geoip);
  assert.deepEqual([loads, queries], [1, 2]);
  assert.deepEqual(rows.map(r => r.ip_region), ["JP", undefined, "JP"]);
  const reordered = [nodes[1], nodes[0], nodes[2]];
  const renamed = [row(), row("Fast"), row("Taipei")];
  const second = await addEntryRegions(renamed, reordered, { nodes, geoip }, load);
  assert.deepEqual([loads, queries], [1, 2]);
  assert.deepEqual(renamed.map(r => r.ip_region), [undefined, "JP", undefined]);
  assert.equal(sourceRegion(renamed[2]).region, "TW");
  const fresh = [row(), row()];
  await addEntryRegions(fresh, [nodes[0], { server: address(3) }], { nodes: reordered, geoip: second }, load);
  assert.deepEqual(fresh.map(r => r.ip_region), ["JP", "SG"]);
  assert.deepEqual([loads, queries], [2, 3]);
  await addEntryRegions([row(), row()], nodes, { nodes, geoip: { ...geoip, version: "older" } }, load);
  assert.deepEqual([loads, queries], [3, 5]);
});
