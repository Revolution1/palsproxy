import { capabilitiesSchema } from "@palsproxy/contracts";
import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { circleFixture } from "./fixtures/circle.ts";

test("a member key diagnoses and corrects a personal script before explicitly applying it to a subscription", async (t) => {
  const f = await circleFixture(t, {
    runtime: true,
    scriptExecution: true,
    origin: "http://127.0.0.1:8788",
    ipMode: "local",
  });
  const capabilities = capabilitiesSchema.parse(await (await f.request("/capabilities", "none")).json());
  assert.deepEqual(capabilities.script_sdk_versions, ["1"]);
  async function issueKey(member: string) {
    const response = await f.request("/api-keys", member, "POST", {
      name: "My assistant",
      expires_in_days: 7,
    });
    assert.equal(response.status, 201);
    return response.json() as Promise<{ token: string; key: { id: string } }>;
  }
  const alice = await issueKey("alice");
  const bob = await issueKey("bob");
  const source = await f.request("/sources", "alice", "POST", {
    name: "Personal source",
    kind: "manual",
    nodes: [{
      name: "Home node", protocol: "ss", server: "example.invalid", port: 443,
      password: "synthetic-script-secret", cipher: "aes-128-gcm",
    }],
  });
  assert.equal(source.status, 201);
  const inputs = [{ source_id: (await source.json()).id, required: true, selector: { mode: "all" } }];
  const script = `export default ctx => ({
    sdk_version: "1", target: "clash-meta",
    nodes: ctx.nodes.map(node => ({ref: node.ref})),
    groups: [{id: "main", name: "Original", type: "select", members: ctx.nodes.map(node => ({kind: "node", ref: node.ref}))}],
    rules: [{type: "MATCH", policy: {kind: "group", id: "main"}}]
  })`;
  const bundle = (source: string) => ({
    sdk_version: "1", target: "clash-meta", payload: { kind: "script", language: "javascript", source },
  });
  const created = await f.request("/recipes", alice.token, "POST", {
    name: "Personal merge", bundle: bundle(script),
  });
  assert.equal(created.status, 201);
  const recipe = await created.json();
  const versions = "/recipes/" + recipe.id + "/versions";
  const catalog = await (await f.request("/recipes?kind=script", alice.token)).json();
  assert.deepEqual(catalog.items.map((item: {id: string}) => item.id), [recipe.id]);
  assert.equal((await f.request(versions + "/1", bob.token)).status, 404);

  const input = {
    name: "Personal subscription", target: "clash-meta", inputs,
    script: { recipe_id: recipe.id, version: 1 },
  };
  const creationHeaders = { "Idempotency-Key": crypto.randomUUID() };
  const sub = await f.request("/subscriptions", alice.token, "POST", input, creationHeaders);
  assert.equal(sub.status, 201);
  const subscription = "/subscriptions/" + (await sub.json()).id;
  const replay = await f.request("/subscriptions", alice.token, "POST", input, creationHeaders);
  assert.equal(replay.status, 201);
  assert.equal("/subscriptions/" + (await replay.json()).id, subscription);
  const link = await f.request(subscription + "/link", alice.token);
  assert.equal(link.status, 200);
  const downloadPath = new URL((await link.json()).url).pathname.replace("/api/v1", "");
  async function groupName() {
    const response = await f.request(downloadPath, "none");
    assert.equal(response.status, 200);
    return parse(await response.text())["proxy-groups"][0].name;
  }
  assert.equal(await groupName(), "G-main Original");

  async function append(code: string, revision: number) {
    const result = await f.request(versions, alice.token, "POST", bundle(code), {
      "If-Match": JSON.stringify(String(revision)),
    });
    assert.equal(result.status, 201);
    return result.json() as Promise<{version: number; revision: number}>;
  }
  const broken = await append(script.replace("{ref: node.ref}", "{ref: 42}"), recipe.revision);
  const failed = await f.request(versions + "/" + broken.version + "/preview", alice.token, "POST", { inputs });
  assert.equal(failed.status, 400);
  const error = (await failed.json()).error;
  assert.equal(error.code, "recipe_script_failed");
  assert.deepEqual(error.fields[0].path, ["nodes", 0, "ref"]);
  const repaired = await append(script.replace("Original", "Corrected"), broken.revision);
  const previewPath = versions + "/" + repaired.version + "/preview";
  const preview = await f.request(previewPath, alice.token, "POST", { inputs });
  assert.equal(preview.status, 200);
  const data = await preview.json();
  assert.equal(data.groups[0].name, "Corrected");
  assert.equal(data.distribution_checked, false);
  assert.equal(data.diagnostics.output_count, 1);
  assert.ok(!JSON.stringify(data).includes("synthetic-script-secret"));
  assert.equal(await groupName(), "G-main Original");

  const applicationPath = versions + "/" + repaired.version + "/application";
  const review = await f.request(applicationPath, alice.token);
  assert.equal(review.status, 200);
  const impact = await review.json();
  assert.deepEqual(impact.subscriptions.map((item: {id: string}) => "/subscriptions/" + item.id), [subscription]);
  assert.equal((await f.request(applicationPath, bob.token, "POST", { impact_token: impact.impact_token })).status, 404);
  const applied = await f.request(applicationPath, alice.token, "POST", { impact_token: impact.impact_token });
  assert.equal(applied.status, 200);
  assert.equal(await groupName(), "G-main Corrected");
  const changed = await (await f.request(subscription, "alice")).json();
  assert.equal(changed.script.version, repaired.version);
  const staleReplay = await f.request("/subscriptions", alice.token, "POST", input, creationHeaders);
  assert.equal(staleReplay.status, 409);
  assert.equal((await staleReplay.json()).error.code, "idempotency_unavailable");

  const revoked = await f.request("/api-keys/" + alice.key.id + "/revoke", "alice", "POST", {});
  assert.equal(revoked.status, 200);
  assert.equal((await f.request(previewPath, alice.token, "POST", { inputs })).status, 401);
  assert.equal((await f.request(applicationPath, alice.token, "POST", { impact_token: impact.impact_token })).status, 401);
});

test("creation receipts reject revoked credentials across sources, groups and machines", async (t) => {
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
    const key = await f.createKey("owner");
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
        "UPDATE api_keys SET revoked_at=1 WHERE id=?",
      )
      .bind(key.key.id)
      .run();
    const replay = await f.request(
      "/" + item.resource,
      key.token,
      "POST",
      item.input,
      headers,
    );
    assert.equal(replay.status, 401, item.resource);
    assert.equal((await replay.json()).error.code, "authentication_required");
  }
});

test("member Key manages owned servers while preserving isolation and revocation", async (t) => {
  const f = await circleFixture(t);
  const { sharedManagedSource } = await import("./fixtures/managed-record.ts");
  const machineId = await sharedManagedSource(f);
  const writer = await f.createKey("alice");
  const reader = await f.createKey("alice");
  const outside = await f.createKey("bob");
  const path = "/machines/" + machineId + "/nodes";
  assert.equal((await f.request(path, outside.token)).status, 404);
  let before = await (await f.request(path, reader.token)).json();
  const input = {name: "API managed node", settings: {protocol: "trojan", listen: "127.0.0.1", port: 9443, server: "example.invalid", server_port: 9443, server_name: "example.invalid", certificate_ref: "main"}};
  const headers = {"If-Match": JSON.stringify(String(before.machine_revision)), "Idempotency-Key": crypto.randomUUID()};
  assert.deepEqual(await (await f.request(path, reader.token)).json(), await (await f.request(path, writer.token)).json());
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
  assert.equal((await f.request("/machines/" + machineId + "/enrollment", writer.token, "POST", {}, {"If-Match": JSON.stringify(String(current.machine_revision))} )).status, 409);
  assert.equal((await f.request("/dns-connections", writer.token)).status, 200);
  assert.equal((await f.request("/machines", writer.token, "POST", {name: "Second server"})).status, 201);
  await f.request("/api-keys/" + writer.key.id + "/revoke", "alice", "POST", {});
  assert.equal((await f.request(path, writer.token)).status, 401);
});
