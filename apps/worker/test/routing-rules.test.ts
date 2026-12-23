import test from "node:test";
import assert from "node:assert/strict";
import {
  routingRulesSchema,
  routingRuleSetsSchema,
} from "@palsproxy/contracts";
import { defaultRuleSets } from "@palsproxy/subscriptions/recipe";
import { circleFixture } from "./fixtures/circle.ts";

test("a rules revision changes live official and referenced plans without changing their links", async (t) => {
  const f = await circleFixture(t, { runtime: true, scriptExecution: true });
  const read = async (who = "alice") =>
    routingRulesSchema.parse(
      await (await f.request("/routing-rules", who)).json(),
    );
  const first = await read();
  assert.equal(first.revision, 1);
  assert.deepEqual(first.sets, defaultRuleSets);
  const sets = structuredClone(first.sets);
  const domain = "ticker.example.invalid";
  sets.binance.domains.push(domain);
  sets.binance.networks.push("192.0.2.0/24");
  sets.binance.regions = ["SG", "JP"];
  const update = (
    revision: number,
    input: unknown,
    who = "owner",
    preview = false,
  ) =>
    f.request(
      "/admin/routing-rules" + (preview ? "/preview" : ""),
      who,
      preview ? "POST" : "PUT",
      input,
      { "If-Match": '"' + revision + '"' },
    );
  assert.equal((await update(1, { sets }, "alice")).status, 403);
  assert.equal(
    (
      await update(1, {
        sets: { ...sets, binance: { ...sets.binance, source: "invalid" } },
      })
    ).status,
    400,
  );
  const preview = await update(1, { sets }, "admin", true);
  assert.equal(preview.status, 200);
  assert.deepEqual(await preview.json(), {
    revision: 2,
    sets,
    previous: first.sets,
  });
  assert.deepEqual(await read(), first);

  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Test",
      kind: "manual",
      nodes: ["Tokyo", "Singapore"].map((name, i) => ({
        name,
        protocol: "ss",
        server: "edge.example.invalid",
        port: 443 + i,
        cipher: "aes-128-gcm",
        password: "synthetic",
      })),
    })
  ).json();
  const inputs = [
    { source_id: source.id, required: true, selector: { mode: "all" } },
  ];
  const custom = {
    groups: [
      {
        id: "daily",
        name: "Daily",
        type: "select",
        members: [{ kind: "nodes" }],
      },
      {
        id: "chosen",
        name: "Chosen",
        type: "select",
        on_empty: "reject",
        members: [{ kind: "nodes", region: "SG" }],
      },
    ],
    rules: [
      {
        type: "DOMAIN",
        value: "private." + domain,
        policy: { kind: "builtin", name: "DIRECT" },
      },
      {
        type: "RULE-SET",
        value: "builtin:exchanges",
        policy: { kind: "group", id: "chosen" },
        comment: "kept",
      },
      { type: "MATCH", policy: { kind: "group", id: "daily" } },
    ],
  };
  async function create(name: string, routing?: unknown) {
    const r = await f.request("/subscriptions", "alice", "POST", {
      name,
      target: "clash-meta",
      inputs,
      routing,
    });
    assert.equal(r.status, 201, (await r.clone().json()).error?.code);
    const sub = await r.json();
    const { url } = await (
      await f.request("/subscriptions/" + sub.id + "/link", "alice")
    ).json();
    return async () => {
      const r = await f.dispatch(url, { method: "GET", headers: {} });
      assert.equal(r.status, 200);
      return r.text();
    };
  }
  const official = await create("Automatic"),
    customLink = await create("Reference", { custom });
  const token = "DOMAIN-SUFFIX," + domain + ",";
  assert(!(await official()).includes(token));
  const before = await customLink();
  assert(before.includes("DOMAIN-SUFFIX,binance.info,G-chosen"));
  assert(!before.includes(token));
  const { token: manager } = await f.createKey("admin");
  const result = await update(1, { sets }, manager);
  assert.equal(result.status, 200);
  assert.deepEqual(await read(), { revision: 2, sets });
  assert.deepEqual(await read("owner"), await result.json());
  assert.equal((await update(1, { rollback: true })).status, 409);
  const automatic = await official(),
    live = await customLink();
  assert(automatic.includes(token + "G-binance"));
  assert(live.includes(token + "G-chosen"));
  assert(live.includes("IP-CIDR,192.0.2.0/24,G-chosen"));
  assert(live.indexOf("DOMAIN,private." + domain) < live.indexOf(token));
  assert(!live.includes("builtin:exchanges") && !live.includes("kept"));
  const plan = async (routing?: unknown, target = "clash-meta") => {
    const r = await f.request("/subscriptions/preview", "alice", "POST", {
      inputs,
      routing,
      target,
    });
    assert.equal(r.status, 200, (await r.clone().json()).error?.code);
    return r.json();
  };
  const auto = await plan();
  assert.equal(auto.rules_revision, 2);
  assert.equal(
    auto.groups.find((g: any) => g.id === "binance").members[0].ref,
    auto.nodes.find((n: any) => n.region === "SG").ref,
  );
  const pinned = await plan({ binance: "JP" });
  assert.equal(
    pinned.groups.find((g: any) => g.id === "binance").members[0].ref,
    pinned.nodes.find((n: any) => n.region === "JP").ref,
  );
  const closed = structuredClone(custom);
  closed.groups[1].members[0] = { kind: "nodes", region: "TW" };
  for (const target of ["clash-meta", "surge", "sing-box"]) {
    const tested = await plan({ custom: closed }, target);
    assert.equal(
      tested.rules.find((r: any) => r.value === domain).policy.name,
      "REJECT",
    );
  }
  const base = "/builtin-recipes/smart-routing";
  const fixed = await (await f.request(base + "/versions/4", "alice")).json();
  const snapshot = await (
    await f.request(base + "/versions/4?rules=active", "alice")
  ).json();
  assert(!fixed.bundle.payload.source.includes(domain));
  assert(snapshot.bundle.payload.source.includes(domain));
  const copy = await (
    await f.request(base + "/copies?rules=active", "alice", "POST", {
      name: "Frozen",
      version: 4,
    })
  ).json();
  const undo = await update(2, { rollback: true });
  assert.equal(undo.status, 200);
  assert.deepEqual(await read(), { revision: 3, sets: first.sets });
  assert.equal(await customLink(), before);
  assert(!(await official()).includes(token));
  const saved = await f.request(
    "/recipes/" + copy.id + "/versions/1/preview",
    "alice",
    "POST",
    { inputs },
  );
  assert.equal(saved.status, 200);
  assert((await saved.json()).rules.some((r: any) => r.value === domain));
});

test("site rule sets reject invalid, overlapping and overly broad destinations", () => {
  for (const domains of [
    ["https://example.invalid"],
    ["example.invalid", "api.example.invalid"],
    ["binance.com"],
    [],
  ]) {
    assert(
      !routingRuleSetsSchema.safeParse({
        ...defaultRuleSets,
        okx: { ...defaultRuleSets.okx, domains },
      }).success,
    );
  }
  for (const networks of [
    ["192.0.2.1/24"],
    ["192.0.2.0/24", "192.0.2.128/25"],
    ["::/0"],
    ["not a network"],
  ]) {
    assert(
      !routingRuleSetsSchema.safeParse({
        ...defaultRuleSets,
        okx: { ...defaultRuleSets.okx, networks },
      }).success,
    );
  }
});
