import test from "node:test";
import assert from "node:assert/strict";
import { parse, stringify } from "yaml";
import { circleFixture } from "./fixtures/circle.ts";

test("a copy can replace one outlet without forking the pinned YAML or the rules", async (t) => {
  const f = await circleFixture(t, {
    runtime: true,
    origin: "http://127.0.0.1:8788",
    ipMode: "local",
  });
  async function source(name: string, count = 1) {
    const r = await f.request("/sources", "alice", "POST", {
      name,
      kind: "manual",
      nodes: Array.from({ length: count }, (_, i) => ({
        name: name + i,
        protocol: "ss",
        server: "example.invalid",
        port: 443 + i,
        password: "synthetic-" + name,
        cipher: "aes-128-gcm",
      })),
    });
    assert.equal(r.status, 201);
    return r.json();
  }
  const main = await source("US-main"),
    backup = await source("US-backup"),
    office = await source("Office", 4);
  const inputs = [main, backup, office].map((src, i) => ({
    source_id: src.id,
    source_alias: ["main", "backup", "office"][i],
    required: true,
    selector: { mode: "all" },
  }));
  const groups = ["daily", "work"].map((id, i) => ({
    id,
    name: id,
    type: i ? "url-test" : "select",
    members: [{ kind: "nodes", source_alias: i ? "office" : "main" }],
  }));
  const daily = { kind: "group", id: "daily" },
    direct = { kind: "builtin", name: "DIRECT" };
  const rules = [
    { type: "DOMAIN", value: "update.example.org", policy: daily },
    ...Array.from({ length: 150 }, (_, i) => ({
      type: "DOMAIN-SUFFIX",
      value: i + ".example.org",
      policy: { kind: "group", id: "work" },
    })),
    { type: "DOMAIN-SUFFIX", value: "lan", policy: direct },
    { type: "GEOIP", value: "CN", policy: direct },
    { type: "MATCH", policy: daily },
  ];
  const yaml =
    "# keep\n" +
    stringify(
      {
        schema_version: 1,
        groups,
        rules,
        base: { "mixed-port": 7892 },
      },
      { aliasDuplicateObjects: false },
    );
  const recipe = await (
    await f.request("/recipes", "alice", "POST", {
      name: "Office test",
      bundle: {
        sdk_version: "1",
        target: "clash-meta",
        payload: { kind: "template", format: "yaml", source: yaml },
      },
    })
  ).json();
  assert.ok(recipe.id, JSON.stringify(recipe.error));
  const body = {
    name: "Office",
    inputs,
    target: "clash-meta",
    template: { recipe_id: recipe.id, version: 1 },
  };
  const original = await (
    await f.request("/subscriptions", "alice", "POST", body)
  ).json();
  assert.equal(original.base_node_count, 5, JSON.stringify(original.error));
  const copy = await (
    await f.request(
      "/subscriptions/" + original.id + "/clone",
      "alice",
      "POST",
      { name: "Copy" },
      { "If-Match": '"1"', "Idempotency-Key": crypto.randomUUID() },
    )
  ).json();
  const path = "/subscriptions/" + copy.id;
  const link = async () =>
    new URL(
      (await (await f.request(path + "/link", "alice")).json()).url,
    ).pathname.replace("/api/v1", "");
  const url = await link();
  const members = [main, backup].map((src) => ({
    kind: "node",
    ref: src.id + ":" + src.nodes[0].id,
  }));
  const custom = {
    groups: [
      { ...groups[0], members: [{ kind: "group", id: "us" }] },
      groups[1],
      { id: "us", name: "US", type: "fallback", members },
    ],
  };
  const preview = await f.request(
    "/recipes/" + recipe.id + "/versions/1/preview",
    "alice",
    "POST",
    { inputs, custom, dns: "cloudflare-doh", append_node_id: true, include_redacted_config: true },
  );
  assert.equal(preview.status, 200);
  const data = await preview.json();
  assert.deepEqual(data.rules, rules);
  const previewGroups = parse(data.redacted_config)["proxy-groups"];
  assert.equal(previewGroups.filter((g: {type:string}) => g.type === "fallback").length, 1);
  assert.deepEqual(previewGroups[0].proxies, [
    previewGroups[2].name, previewGroups[3].name, ...previewGroups[2].proxies,
  ]);
  assert.equal(previewGroups[3].type, "url-test");
  assert.deepEqual(previewGroups[3].proxies, previewGroups[2].proxies);
  assert.deepEqual(parse(data.redacted_config).dns.nameserver, ["https://1.1.1.1/dns-query"]);
  assert.equal(parse(data.redacted_config).proxies.length, 6);
  assert.doesNotMatch(data.redacted_config, /synthetic-|example\.invalid/);
  assert.equal(data.nodes.length, 6);
  const draft = { ...body, name: "Copy", routing: { custom, dns: "cloudflare-doh", append_node_id: true } };
  const save = await f.request(path, "alice", "PUT", draft, {
    "If-Match": '"1"',
  });
  assert.equal(save.status, 200);
  assert.deepEqual(
    (await (await f.request(path, "alice")).json()).routing.custom,
    custom,
  );
  assert.equal(await link(), url);
  const list = await (await f.request("/subscriptions", "alice")).json();
  const summary = list.items.find((i: { id: string }) => i.id === copy.id);
  assert.equal(summary.has_custom_routing, true);
  assert.equal(summary.routing?.custom, undefined);
  const config = await (
    await f.request(path + "/configuration-preview", "alice", "POST", {})
  ).json();
  assert.equal(parse(config.yaml)["proxy-groups"][2].type, "fallback");
  const secondCopy = await (
    await f.request(
      path + "/clone",
      "alice",
      "POST",
      { name: "Second copy" },
      { "If-Match": '"2"', "Idempotency-Key": crypto.randomUUID() },
    )
  ).json();
  assert.deepEqual(secondCopy.routing, draft.routing);
  const output = parse(await (await f.request(url, "none")).text());
  assert.deepEqual(output["proxy-groups"], previewGroups);
  assert.deepEqual(output["proxy-groups"], parse(config.yaml)["proxy-groups"]);
  assert.deepEqual(output.dns, parse(config.yaml).dns);
  assert.equal(output.dns.enable, true);
  assert.equal(output["mixed-port"], 7892);
  assert.equal(output.proxies.length, 6);
  assert.equal(output.rules.length, 154);
  assert.deepEqual(output.rules.slice(-2), [
    "GEOIP,CN,DIRECT",
    "MATCH," + output["proxy-groups"][0].name,
  ]);
  assert.equal(output["proxy-groups"][1].proxies.length, 4);
  const fallback = output["proxy-groups"][2].proxies;
  assert.match(fallback[0], /^US-main0 \[[0-9a-f]{8}\]$/);
  assert.match(fallback[1], /^US-backup0 \[[0-9a-f]{8}\]$/);
  assert.deepEqual(fallback, parse(data.redacted_config)["proxy-groups"][2].proxies);
  assert.deepEqual(fallback, parse(config.yaml)["proxy-groups"][2].proxies);
  assert.equal(output["proxy-groups"][2].type, "fallback");
  assert.equal(
    (await (await f.request("/subscriptions/" + original.id, "alice")).json())
      .base_node_count,
    5,
  );
  assert.equal(
    (
      await (
        await f.request("/recipes/" + recipe.id + "/versions/1", "alice")
      ).json()
    ).bundle.payload.source,
    yaml,
  );
  for (const change of [
    { target: "sing-box" },
    { inputs: inputs.slice(1) },
    {
      routing: {
        custom: { groups: [{ ...groups[0], members: [daily] }, groups[1]] },
      },
    },
  ]) {
    assert.equal(
      (
        await f.request(
          path,
          "alice",
          "PUT",
          { ...draft, ...change },
          { "If-Match": '"2"' },
        )
      ).status,
      400,
    );
  }
  assert.equal((await (await f.request(path, "alice")).json()).revision, 2);
  const routing = {
    append_node_id: true,
    dns: {
      mode: "redir-host",
      default: "remote",
      "proxy-server": "local",
      servers: {
        local: { nameservers: ["system"] },
        remote: { nameservers: ["https://1.1.1.1/dns-query"], via: "daily" },
      },
      rules: [],
    },
    custom: {
      groups: [{ ...groups[0], members: [{ kind: "nodes", region: "US" }] }],
      rules: rules.slice(-2).map((rule) => ({ ...rule, comment: "private rule note" })),
    },
  };
  const trial = await f.request("/subscriptions/preview", "alice", "POST", {
    inputs,
    routing,
    include_redacted_config: true,
  });
  assert.equal(trial.status, 200);
  const trialData = await trial.json();
  assert.equal(trialData.nodes.length, 2);
  assert.match(parse(trialData.redacted_config).proxies[0].name, / \[[0-9a-f]{8}\]$/);
  const unbound = await f.request("/subscriptions", "alice", "POST", {
    inputs,
    routing,
    name: "Simple",
    target: "clash-meta",
  });
  assert.equal(unbound.status, 201);
  const simple = await unbound.json();
  assert.equal(simple.base_node_count, 2);
  const detail = await (await f.request("/subscriptions/" + simple.id, "alice")).json();
  assert.deepEqual(detail.routing.custom.rules, routing.custom.rules);
  const simpleURL = new URL(
    (
      await (
        await f.request("/subscriptions/" + simple.id + "/link", "alice")
      ).json()
    ).url,
  );
  const download = await f.request(simpleURL.pathname.replace("/api/v1", ""), "none");
  assert.equal(download.status, 200);
  const configText = await download.text();
  const actual = parse(configText);
  assert.deepEqual(actual.dns, parse(trialData.redacted_config).dns);
  assert.deepEqual(actual.dns.nameserver, [
    "https://1.1.1.1/dns-query#" + actual["proxy-groups"][0].name,
  ]);
  assert.equal(actual.proxies.length, 2);
  assert.doesNotMatch(configText, /private rule note/);
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        { ...body, template: null },
        { "If-Match": '"2"' },
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        { ...body, routing: {} },
        { "If-Match": '"2"' },
      )
    ).status,
    200,
  );
  assert.equal(
    (await (await f.request(path, "alice")).json()).base_node_count,
    5,
  );
  assert.equal(
    (
      await f.request("/subscriptions/preview", "bob", "POST", {
        inputs,
        routing,
      })
    ).ok,
    false,
  );
});
