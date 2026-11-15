import { capabilitiesSchema } from "@palsproxy/contracts";
import test from "node:test";
import { keyPresets } from "../../web/src/features/circle/key-presets.ts";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { circleFixture } from "./fixtures/circle.ts";

test("scoped API key completes script subscription workflow and loses receipt access with its resource grant", async (t) => {
  const f = await circleFixture(t, {
    runtime: true,
    scriptExecution: true,
    origin: "http://127.0.0.1:8788",
    ipMode: "local",
  });
  const capabilities = capabilitiesSchema.parse(await (await f.request("/capabilities", "none")).json());
  assert.deepEqual(capabilities.script_sdk_versions, ["1"]);
  const key = await f.createKey(
    "alice",
    [
      "sources:read",
      "sources:write",
      "recipes:read",
      "recipes:write",
      "subscriptions:read",
      "subscriptions:write",
      "subscriptions:links",
    ],
    {
      ...f.policy,
      sources: { existing_ids: [], allow_create: true },
      recipes: { existing_ids: [], allow_create: true },
      subscriptions: { existing_ids: [], allow_create: true },
    } as Parameters<typeof f.createKey>[2],
  );
  const sourceResponse = await f.request("/sources", key.token, "POST", {
    name: "Automation source",
    kind: "manual",
    nodes: [
      {
        name: "Node",
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        password: "synthetic-automation",
        cipher: "aes-128-gcm",
      },
    ],
  });
  assert.equal(sourceResponse.status, 201);
  const source = await sourceResponse.json();
  const script =
    "export default async ctx=>({sdk_version:'1',target:'clash-meta',nodes:ctx.nodes.map(n=>({ref:n.ref})),groups:[{id:'main',name:'Automated',type:'select',members:ctx.nodes.map(n=>({kind:'node',ref:n.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'main'}}]})";
  const recipeResponse = await f.request("/recipes", key.token, "POST", {
    name: "Automation script",
    bundle: {
      sdk_version: "1",
      target: "clash-meta",
      payload: { kind: "script", language: "javascript", source: script },
    },
  });
  assert.equal(recipeResponse.status, 201);
  const recipe = await recipeResponse.json();
  const inputs = [
    { source_id: source.id, required: true, selector: { mode: "all" } },
  ];
  const preview = await f.request(
    `/recipes/${recipe.id}/versions/1/preview`,
    key.token,
    "POST",
    { inputs },
  );
  assert.equal(preview.status, 200);
  assert.equal((await preview.json()).nodes.length, 1);
  const assetPolicy = {
    ...f.policy,
    sources: {existing_ids: [source.id], allow_create: false},
    recipes: {existing_ids: [recipe.id], allow_create: false},
    subscriptions: {existing_ids: [], allow_create: true},
  } as Parameters<typeof f.createKey>[2];
  const previewKey = await f.createKey("alice", [...keyPresets.recipePreview], assetPolicy);
  const previewPath = "/recipes/" + recipe.id + "/versions/1/preview";
  const scopedPreview = await f.request(previewPath, previewKey.token, "POST", {inputs});
  assert.equal(scopedPreview.status, 200);
  const sessionPreview = await f.request(previewPath, "alice", "POST", {inputs});
  assert.deepEqual(await scopedPreview.json(), await sessionPreview.json());
  const uploadKey = await f.createKey("alice", [...keyPresets.recipes], assetPolicy);
  assert.equal((await f.request(previewPath, uploadKey.token, "POST", {inputs})).status, 403);
  const applyKey = await f.createKey("alice", [...keyPresets.recipeApply], assetPolicy);
  const applyInput = {name: "Preset asset application", target: "clash-meta", inputs, template: {recipe_id: recipe.id, version: 1}};
  assert.equal((await f.request("/subscriptions", previewKey.token, "POST", applyInput)).status, 403);
  const applied = await f.request("/subscriptions", applyKey.token, "POST", applyInput);
  assert.equal(applied.status, 201);
  const appliedSub = await applied.json();
  assert.equal((await f.request("/subscriptions/" + appliedSub.id, applyKey.token)).status, 200);
  assert.equal((await f.request("/subscriptions/" + appliedSub.id + "/link", applyKey.token)).status, 403);

  const input = {
      name: "Automation subscription",
      target: "clash-meta",
      inputs,
      template: { recipe_id: recipe.id, version: 1 },
    },
    headers = { "Idempotency-Key": crypto.randomUUID() };
  const created = await f.request(
    "/subscriptions",
    key.token,
    "POST",
    input,
    headers,
  );
  assert.equal(created.status, 201);
  const sub = await created.json();
  const replay = await f.request(
    "/subscriptions",
    key.token,
    "POST",
    input,
    headers,
  );
  assert.equal(replay.status, 201);
  assert.equal((await replay.json()).id, sub.id);
  const link = await (
    await f.request(`/subscriptions/${sub.id}/link`, key.token)
  ).json();
  const download = await f.request(
    new URL(link.url).pathname.replace("/api/v1", ""),
    "none",
  );
  assert.equal(download.status, 200);
  assert.equal(
    parse(await download.text())["proxy-groups"][0].name,
    "G-main Automated",
  );

  // Upgrade an existing subscription only after preview; preserve its original link.
  const upgradeKey = await f.createKey("alice", [...keyPresets.recipeApply], {
    ...assetPolicy, subscriptions: {existing_ids: [sub.id], allow_create: false},
  } as Parameters<typeof f.createKey>[2]);
  const existing = await (await f.request("/subscriptions/" + sub.id, upgradeKey.token)).json();
  const catalog = await (await f.request("/recipes", upgradeKey.token)).json();
  const asset = catalog.items.find((item: {id: string}) => item.id === recipe.id);
  const newBundle = {sdk_version: "1", target: "clash-meta", payload: {kind: "script", language: "javascript", source: script.replace("Automated", "Updated")}};
  const appended = await f.request("/recipes/" + recipe.id + "/versions", upgradeKey.token, "POST", newBundle, {"If-Match": JSON.stringify(String(asset.revision)), "Idempotency-Key": crypto.randomUUID()});
  assert.equal(appended.status, 201, await appended.clone().text());
  const version = await appended.json();
  const previewNew = await f.request("/recipes/" + recipe.id + "/versions/" + version.version + "/preview", upgradeKey.token, "POST", {inputs: existing.inputs});
  assert.equal(previewNew.status, 200, await previewNew.clone().text());
  assert.equal((await previewNew.json()).distribution_checked, false);
  const unchanged = await (await f.request("/subscriptions/" + sub.id, upgradeKey.token)).json();
  assert.equal(unchanged.revision, existing.revision);
  assert.deepEqual(unchanged.template, existing.template);
  const upgrade = {name: existing.name, target: existing.target, inputs: existing.inputs, template: {...existing.template, version: version.version}, script: existing.script};
  const applyHeaders = {"If-Match": JSON.stringify(String(existing.revision))};
  assert.equal((await f.request("/subscriptions/" + sub.id, previewKey.token, "PUT", upgrade, applyHeaders)).status, 403);
  const appliedExisting = await f.request("/subscriptions/" + sub.id, upgradeKey.token, "PUT", upgrade, applyHeaders);
  assert.equal(appliedExisting.status, 200, await appliedExisting.clone().text());
  assert.equal((await f.request("/subscriptions/" + sub.id, upgradeKey.token, "PUT", upgrade, applyHeaders)).status, 409);
  const afterKey = await (await f.request("/subscriptions/" + sub.id, upgradeKey.token)).json();
  const afterSession = await (await f.request("/subscriptions/" + sub.id, "alice")).json();
  assert.deepEqual(afterKey, afterSession);
  assert.equal(afterKey.template.version, version.version);
  assert.deepEqual(afterKey.inputs, existing.inputs);
  const retainedLink = await (await f.request("/subscriptions/" + sub.id + "/link", key.token)).json();
  assert.equal(retainedLink.url, link.url);
  const upgradedDownload = await f.request(new URL(link.url).pathname.replace("/api/v1", ""), "none");
  assert.equal(upgradedDownload.status, 200);
  assert.equal(parse(await upgradedDownload.text())["proxy-groups"][0].name, "G-main Updated");
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.subscriptions.existing_ids',json('[]')) WHERE id=?",
    )
    .bind(key.key.id)
    .run();
  assert.equal(
    (await f.request("/subscriptions/" + sub.id, key.token)).status,
    403,
  );
  const revokedReplay = await f.request(
    "/subscriptions",
    key.token,
    "POST",
    input,
    headers,
  );
  assert.equal(revokedReplay.status, 409);
  assert.equal(
    (await revokedReplay.json()).error.code,
    "idempotency_unavailable",
  );
  assert.equal(
    (await f.request("/subscriptions/" + sub.id, "alice")).status,
    200,
  );
  await f.db
    .prepare("UPDATE api_keys SET revoked_at=1 WHERE id=?")
    .bind(key.key.id)
    .run();
  assert.equal(
    (await f.request("/recipes/" + recipe.id + "/versions/1", key.token))
      .status,
    401,
  );
});

test("creation receipts require current source, group and machine resource grants", async (t) => {
  const f = await circleFixture(t);
  const capabilities = capabilitiesSchema.parse(await (await f.request("/capabilities", "none")).json());
  assert.deepEqual(capabilities.script_sdk_versions, []);
  const cases = [
    {
      resource: "sources",
      scope: "sources:write",
      input: {
        name: "Receipt source",
        kind: "manual",
        nodes: [
          {
            name: "Node",
            protocol: "ss",
            server: "example.invalid",
            port: 443,
            password: "synthetic",
            cipher: "aes-128-gcm",
          },
        ],
      },
    },
    {
      resource: "groups",
      scope: "groups:manage",
      input: { name: "Receipt group" },
    },
    {
      resource: "machines",
      scope: "machines:write",
      input: { name: "Receipt machine" },
    },
  ] as const;
  for (const item of cases) {
    const key = await f.createKey("owner", [item.scope], {
      ...f.policy,
      [item.resource]: { existing_ids: [], allow_create: true },
    } as Parameters<typeof f.createKey>[2]);
    const headers = { "Idempotency-Key": crypto.randomUUID() };
    const created = await f.request(
      "/" + item.resource,
      key.token,
      "POST",
      item.input,
      headers,
    );
    assert.equal(created.status, 201, item.resource);
    assert.equal(
      (
        await f.request(
          "/" + item.resource,
          key.token,
          "POST",
          item.input,
          headers,
        )
      ).status,
      201,
      item.resource,
    );
    await f.db
      .prepare(
        "UPDATE api_keys SET resource_policy=json_set(resource_policy,?,json('[]')) WHERE id=?",
      )
      .bind("$." + item.resource + ".existing_ids", key.key.id)
      .run();
    const replay = await f.request(
      "/" + item.resource,
      key.token,
      "POST",
      item.input,
      headers,
    );
    assert.equal(replay.status, 409, item.resource);
    assert.equal((await replay.json()).error.code, "idempotency_unavailable");
  }
});

test("node maintenance preset manages only selected servers and never grants pairing or DNS access", async (t) => {
  const f = await circleFixture(t);
  const { sharedManagedSource } = await import("./fixtures/managed-record.ts");
  const machineId = await sharedManagedSource(f);
  const policy = {...f.policy, machines: {existing_ids: [machineId], allow_create: false}} as Parameters<typeof f.createKey>[2];
  const writer = await f.createKey("alice", [...keyPresets.machineManage], policy);
  const reader = await f.createKey("alice", [...keyPresets.machines], policy);
  const outside = await f.createKey("alice", [...keyPresets.machineManage], f.policy);
  const path = "/machines/" + machineId + "/nodes";
  assert.equal((await f.request(path, outside.token)).status, 404);
  let before = await (await f.request(path, reader.token)).json();
  const input = {name: "API managed node", settings: {protocol: "trojan", listen: "127.0.0.1", port: 9443, server: "example.invalid", server_port: 9443, server_name: "example.invalid", certificate_ref: "main"}};
  const headers = {"If-Match": JSON.stringify(String(before.machine_revision)), "Idempotency-Key": crypto.randomUUID()};
  assert.equal((await f.request(path, reader.token, "POST", input, headers)).status, 403);
  const created = await f.request(path, writer.token, "POST", input, headers);
  assert.equal(created.status, 201, await created.clone().text());
  let current = await (await f.request(path, writer.token)).json();
  let node = current.items.find((item: {name: string}) => item.name === input.name);
  assert.ok(node);
  const nodePath = path + "/" + node.node_id;
  const updated = await f.request(nodePath, writer.token, "PUT", {...input, name: "Updated API node", node_revision: node.revision}, {"If-Match": JSON.stringify(String(current.machine_revision))});
  assert.equal(updated.status, 200, await updated.clone().text());
  for (const paused of [true, false]) {
    current = await (await f.request(path, writer.token)).json();
    node = current.items.find((item: {node_id: string}) => item.node_id === node.node_id);
    const changed = await f.request(nodePath + "/state", writer.token, "PUT", {paused, node_revision: node.revision}, {"If-Match": JSON.stringify(String(current.machine_revision))});
    assert.equal(changed.status, 200, await changed.clone().text());
    const keyView = await (await f.request(nodePath, reader.token)).json();
    const sessionView = await (await f.request(nodePath, "alice")).json();
    assert.deepEqual(keyView, sessionView);
    const listed = await (await f.request(path, reader.token)).json();
    assert.equal(listed.items.find((item: {node_id: string}) => item.node_id === node.node_id).paused, paused);
  }
  assert.equal((await f.request("/machines/" + machineId + "/enrollment", writer.token, "POST", {}, {"If-Match": JSON.stringify(String(current.machine_revision))})).status, 403);
  assert.equal((await f.request("/dns-connections", writer.token)).status, 403);
  assert.equal((await f.request("/machines", writer.token, "POST", {name: "Not granted"})).status, 403);
  await f.request("/api-keys/" + writer.key.id + "/revoke", "alice", "POST", {});
  assert.equal((await f.request(path, writer.token)).status, 401);
});
