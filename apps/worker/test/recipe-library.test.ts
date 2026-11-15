import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { recipesResponseSchema } from "@palsproxy/contracts";

test("recipe library counts all fixed versions once per readable subscription and filters types before pagination", async (t) => {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Source",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          password: "private",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  const bundle = {
    sdk_version: "1",
    target: "clash-meta",
    payload: {
      kind: "template",
      format: "json",
      source: await readFile(
        new URL(
          "../../../packages/subscriptions/examples/template.json",
          import.meta.url,
        ),
        "utf8",
      ),
    },
  };
  const asset = await (
    await f.request("/recipes", "alice", "POST", {
      name: "My template",
      bundle,
    })
  ).json();
  assert.equal(
    (
      await f.request(
        `/recipes/${asset.id}/versions`,
        "alice",
        "POST",
        bundle,
        { "If-Match": '"1"' },
      )
    ).status,
    201,
  );
  const subs = [];
  for (const version of [1, 2]) {
    const response = await f.request("/subscriptions", "alice", "POST", {
      name: "Private sub " + version,
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
      template: { recipe_id: asset.id, version },
    });
    assert.equal(response.status, 201, await response.clone().text());
    subs.push(await response.json());
  }
  assert.equal(
    (
      await f.request(
        `/subscriptions/${subs[0].id}/status`,
        "alice",
        "PUT",
        { status: "paused" },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const list = async (who = "alice", path = "/recipes") =>
    recipesResponseSchema.parse(await (await f.request(path, who)).json());
  const own = await list();
  assert.equal(own.items[0].subscription_count, 2);
  assert.equal(own.items[0].target, "clash-meta");
  assert.equal(own.items[0].sdk_version, "1");
  assert(!JSON.stringify(own).includes("Private sub"));
  assert(!JSON.stringify(own).includes(bundle.payload.source));
  const key = await f.createKey("alice", ["recipes:read"], {
    ...f.policy,
    recipes: { existing_ids: [asset.id], allow_create: false },
    subscriptions: { existing_ids: [subs[0].id], allow_create: false },
  });
  assert.equal((await list(key.token)).items[0].subscription_count, null);
  await f.db
    .prepare("UPDATE api_keys SET scopes=? WHERE id=?")
    .bind(JSON.stringify(["recipes:read", "subscriptions:read"]), key.key.id)
    .run();
  assert.equal((await list(key.token)).items[0].subscription_count, 1);
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.subscriptions.existing_ids',json('[]')) WHERE id=?",
    )
    .bind(key.key.id)
    .run();
  assert.equal((await list(key.token)).items[0].subscription_count, 0);
  assert.deepEqual((await list("bob")).items, []);
  const scriptBundle = {
    sdk_version: "1",
    target: "clash-meta",
    payload: {
      kind: "script",
      language: "javascript",
      source: "export default ()=>({})",
    },
  };
  for (let i = 0; i < 51; i++)
    assert.equal(
      (
        await f.request("/recipes", "alice", "POST", {
          name: "Script " + i,
          bundle: scriptBundle,
        })
      ).status,
      201,
    );
  assert.equal((await list("alice", "/recipes?kind=template")).items.length, 1);
  const first = await list("alice", "/recipes?kind=script");
  assert.equal(first.items.length, 50);
  assert(
    first.items.every((a) => a.kind === "script" && a.subscription_count === 0),
  );
  assert(first.next_cursor);
  const second = await list(
    "alice",
    "/recipes?kind=script&cursor=" + first.next_cursor,
  );
  assert.equal(second.items.length, 1);
  assert.equal(second.next_cursor, null);
  assert.equal(
    new Set([...first.items, ...second.items].map((a) => a.id)).size,
    51,
  );
  assert.equal((await f.request("/recipes?kind=invalid", "alice")).status, 400);
});
