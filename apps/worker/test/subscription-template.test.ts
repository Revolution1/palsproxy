import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { circleFixture } from "./fixtures/circle.ts";
import { readFile } from "node:fs/promises";

test("subscriptions pin template versions, retain bindings on ordinary edits and re-render after source removal", async (t) => {
  const f = await circleFixture(t, {
    runtime: true,
    origin: "http://127.0.0.1:8788",
    ipMode: "local",
  });
  const makeSource = async (name: string) => {
    const r = await f.request("/sources", "alice", "POST", {
      name,
      kind: "manual",
      nodes: [
        {
          name,
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          password: "synthetic-" + name,
          cipher: "aes-128-gcm",
        },
      ],
    });
    assert.equal(r.status, 201);
    return r.json();
  };
  const a = await makeSource("A"),
    b = await makeSource("B");
  const template = JSON.parse(
    await readFile(
      new URL(
        "../../../packages/subscriptions/examples/template.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const bundle = (port: number) => ({
    sdk_version: "1",
    target: "clash-meta",
    payload: {
      kind: "template",
      format: "json",
      source: JSON.stringify({
        ...template,
        base: { ...template.base, "mixed-port": port },
      }),
    },
  });
  const uploaded = await f.request("/recipes", "alice", "POST", {
    name: "Pinned",
    bundle: bundle(7891),
  });
  assert.equal(uploaded.status, 201);
  const recipe = await uploaded.json();
  const input = {
    name: "Templated",
    target: "clash-meta",
    template: { recipe_id: recipe.id, version: 1 },
    inputs: [
      { source_id: a.id, required: true, selector: { mode: "all" } },
      { source_id: b.id, required: false, selector: { mode: "all" } },
    ],
  };
  const created = await f.request("/subscriptions", "alice", "POST", input);
  assert.equal(created.status, 201, await created.clone().text());
  const sub = await created.json();
  assert.equal(sub.base_node_count, 2);
  assert.ok(sub.base_generated_at);
  assert.deepEqual(sub.template, input.template);
  const link = await (
      await f.request("/subscriptions/" + sub.id + "/link", "alice")
    ).json(),
    path = new URL(link.url).pathname.replace("/api/v1", "");
  const download = async () => {
    const response = await f.request(path, "none");
    assert.equal(response.status, 200, await response.clone().text());
    return parse(await response.text());
  };
  assert.equal((await download())["mixed-port"], 7891);
  assert.equal(
    (
      await f.request(
        "/recipes/" + recipe.id + "/versions",
        "alice",
        "POST",
        bundle(7892),
        { "If-Match": '"1"' },
      )
    ).status,
    201,
  );
  assert.equal((await download())["mixed-port"], 7891);
  const { template: ignored, ...ordinary } = input;
  assert.equal(
    (
      await f.request(
        "/subscriptions/" + sub.id,
        "alice",
        "PUT",
        { ...ordinary, name: "Rename only" },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  assert.deepEqual(
    (await (await f.request("/subscriptions/" + sub.id, "alice")).json())
      .template,
    input.template,
  );
  assert.equal((await download())["mixed-port"], 7891);
  await f.db
    .prepare(
      "UPDATE sources SET status='archived',revision=revision+1 WHERE id=?",
    )
    .bind(b.id)
    .run();
  const pruned = await download();
  assert.equal(pruned.proxies.length, 1);
  assert.deepEqual(pruned["proxy-groups"][0].proxies, [pruned.proxies[0].name]);
  const onlyA = {
    ...input,
    inputs: [input.inputs[0]],
    template: { recipe_id: recipe.id, version: 2 },
  };
  assert.equal(
    (
      await f.request("/subscriptions/" + sub.id, "alice", "PUT", onlyA, {
        "If-Match": '"2"',
      })
    ).status,
    200,
  );
  assert.equal((await download())["mixed-port"], 7892);
  const rotated = await (
    await f.request("/subscriptions/" + sub.id + "/link", "alice")
  ).json();
  assert.equal(rotated.url, link.url);
  assert.equal(
    (
      await f.request(
        "/subscriptions/" + sub.id,
        "alice",
        "PUT",
        { ...onlyA, template: null },
        { "If-Match": '"3"' },
      )
    ).status,
    200,
  );
  assert.equal((await download())["mixed-port"], 7890);
  const denied = await f.request("/subscriptions", "bob", "POST", {
    ...onlyA,
    inputs: [input.inputs[0]],
  });
  assert.notEqual(denied.status, 201);
});

test("template selection does not reserve unused-source IP slots and keys must read the pinned recipe", async (t) => {
  const f = await circleFixture(t, {
    runtime: true,
    origin: "http://127.0.0.1:8788",
    ipMode: "local",
  });
  const sources = [];
  for (const name of ["Used", "Unused"]) {
    const source = await (
      await f.request("/sources", "alice", "POST", {
        name,
        kind: "manual",
        nodes: [
          {
            name,
            protocol: "ss",
            server: "example.invalid",
            port: 443,
            password: "synthetic-" + name,
            cipher: "aes-128-gcm",
          },
        ],
      })
    ).json();
    sources.push(source);
    assert.equal(
      (
        await f.request(
          "/sources/" + source.id + "/distribution",
          "alice",
          "PUT",
          { enabled: true, max_unique_ips: 1, window_seconds: 21600 },
          { "If-Match": '"1"' },
        )
      ).status,
      200,
    );
  }
  const template = {
    schema_version: 1,
    groups: [
      {
        id: "used",
        name: "Used",
        type: "select",
        members: [{ kind: "nodes", source_id: sources[0].id }],
      },
    ],
    rules: [{ type: "MATCH", policy: { kind: "group", id: "used" } }],
  };
  const recipe = await (
    await f.request("/recipes", "alice", "POST", {
      name: "Selective",
      bundle: {
        sdk_version: "1",
        target: "clash-meta",
        payload: {
          kind: "template",
          format: "json",
          source: JSON.stringify(template),
        },
      },
    })
  ).json();
  const input = {
    name: "Selected",
    target: "clash-meta",
    template: { recipe_id: recipe.id, version: 1 },
    inputs: sources.map((source) => ({
      source_id: source.id,
      required: true,
      selector: { mode: "all" },
    })),
  };
  const policy = {
    ...f.policy,
    sources: { existing_ids: sources.map((s) => s.id), allow_create: false },
    subscriptions: { existing_ids: [], allow_create: true },
    recipes: { existing_ids: [recipe.id], allow_create: false },
  };
  const denied = await f.createKey(
    "alice",
    ["subscriptions:write", "sources:read"],
    policy,
  );
  assert.equal(
    (await f.request("/subscriptions", denied.token, "POST", input)).status,
    404,
  );
  const key = await f.createKey(
    "alice",
    ["subscriptions:write", "sources:read", "recipes:read"],
    policy,
  );
  const response = await f.request("/subscriptions", key.token, "POST", input);
  assert.equal(response.status, 201, await response.clone().text());
  const sub = await response.json();
  const link = await (
    await f.request("/subscriptions/" + sub.id + "/link", "alice")
  ).json();
  const downloaded = await f.request(
    new URL(link.url).pathname.replace("/api/v1", ""),
    "none",
  );
  assert.equal(downloaded.status, 200);
  const config = parse(await downloaded.text());
  assert.equal(config.proxies.length, 1);
  assert.equal(config.proxies[0].password, "synthetic-Used");
  assert.equal(
    await f.db
      .prepare(
        "SELECT count(*) AS n FROM source_ip_issues i JOIN source_limit_bindings b ON b.group_id=i.group_id WHERE b.source_id=?",
      )
      .bind(sources[0].id)
      .first("n"),
    1,
  );
  assert.equal(
    await f.db
      .prepare(
        "SELECT count(*) AS n FROM source_ip_issues i JOIN source_limit_bindings b ON b.group_id=i.group_id WHERE b.source_id=?",
      )
      .bind(sources[1].id)
      .first("n"),
    0,
  );
  await assert.rejects(
    f.db
      .prepare("UPDATE subscriptions SET owner_id=? WHERE id=?")
      .bind(f.ids.bob, sub.id)
      .run(),
    /subscription_template_invalid/,
  );
  const api = await (await f.request("/openapi.json")).json();
  assert(api.paths["/api/v1/subscriptions"].post.requestBody);
  assert(
    api.paths["/api/v1/subscriptions"].post["x-additional-scope-conditions"][
      "recipes:read"
    ],
  );
});
