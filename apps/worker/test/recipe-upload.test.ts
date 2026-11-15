import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { RecipeService } from "../src/services/recipes.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";
import { recipeBundleSchema } from "@palsproxy/contracts";
const bundle = {
  sdk_version: "1",
  target: "clash-meta",
  payload: {
    kind: "script",
    language: "javascript",
    source: 'export default ()=>{throw new Error("never execute on upload")}',
  },
};
test("recipe upload encrypts code, retries exactly once and never executes or applies it", async (t) => {
  const f = await circleFixture(t);
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  const service = () => new RecipeService(f.env, p),
    key = crypto.randomUUID(),
    input = { name: "Private code", bundle };
  const results = await Promise.all([
    service().create(input, key),
    service().create(input, key),
  ]);
  assert.deepEqual(results[0], results[1]);
  const first = results[0];
  assert.equal(first.state, "stored");
  const read = await service().read(first.id, 1);
  assert.equal(read.created_at, first.created_at);
  assert.deepEqual(read.bundle, bundle);
  const rows = await f.db
    .prepare("SELECT content_ciphertext FROM recipe_versions")
    .all();
  assert(!JSON.stringify(rows).includes("never execute"));
  await assert.rejects(service().create({ ...input, name: "Changed" }, key), {
    code: "idempotency_conflict",
  });
  const secondBundle = {
      ...bundle,
      payload: { ...bundle.payload, source: "export default ()=>({})" },
    },
    appendKey = crypto.randomUUID();
  const second = await service().append(first.id, 1, secondBundle, appendKey);
  assert.equal(second.version, 2);
  assert.deepEqual(
    await service().append(first.id, 1, secondBundle, appendKey),
    second,
  );
  assert.deepEqual((await service().read(first.id, 1)).bundle, bundle);
  await assert.rejects(
    service().append(first.id, 1, bundle, crypto.randomUUID()),
    { code: "revision_conflict" },
  );
  await assert.rejects(
    service().append(
      first.id,
      2,
      {
        ...bundle,
        payload: { kind: "template", format: "json", source: "{}" },
      },
      crypto.randomUUID(),
    ),
    { code: "invalid_input" },
  );
  assert.equal(
    await f.db.prepare("SELECT count(*) AS n FROM recipe_versions").first("n"),
    2,
  );
  assert.equal(
    await f.db.prepare("SELECT count(*) AS n FROM subscriptions").first("n"),
    0,
  );
  await f.db
    .prepare("UPDATE sessions SET revoked_at=1 WHERE token_hash=?")
    .bind(p.hash)
    .run();
  await assert.rejects(service().create(input, key), {
    code: "revision_conflict",
  });
});
test("upload formats bound UTF-8 bytes and distinguish stored JSON templates from executable JS", () => {
  assert(recipeBundleSchema.safeParse(bundle).success);
  assert(
    !recipeBundleSchema.safeParse({
      ...bundle,
      payload: { ...bundle.payload, source: "界".repeat(22000) },
    }).success,
  );
  assert(
    !recipeBundleSchema.safeParse({
      ...bundle,
      payload: { ...bundle.payload, language: "typescript" },
    }).success,
  );
  for (const source of ["[]", "null", "invalid"])
    assert(
      !recipeBundleSchema.safeParse({
        ...bundle,
        payload: { kind: "template", format: "json", source },
      }).success,
    );
  assert(
    recipeBundleSchema.safeParse({
      ...bundle,
      payload: {
        kind: "template",
        format: "json",
        source: '{"mixed-port":7890}',
      },
    }).success,
  );
});

test("upload receipt replay checks current key grants and write-only keys cannot read code", async (t) => {
  const f = await circleFixture(t),
    key = await f.createKey("alice", ["sources:read"]);
  await f.db
    .prepare(
      "UPDATE api_keys SET scopes=?,resource_policy=json_set(resource_policy,'$.recipes',json(?)) WHERE id=?",
    )
    .bind(
      JSON.stringify(["recipes:write"]),
      JSON.stringify({ existing_ids: [], allow_create: true }),
      key.key.id,
    )
    .run();
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "key",
    hash: await digest(key.token),
    key_id: key.key.id,
    created_at: 100,
  };
  const service = () => new RecipeService(f.env, p),
    requestKey = crypto.randomUUID(),
    input = { name: "Key upload", bundle };
  const first = await service().create(input, requestKey);
  assert.deepEqual(await service().create(input, requestKey), first);
  await assert.rejects(service().read(first.id, 1), { code: "not_found" });
  await service().append(first.id, 1, bundle, crypto.randomUUID());
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.recipes.existing_ids',json('[]')) WHERE id=?",
    )
    .bind(key.key.id)
    .run();
  await assert.rejects(service().create(input, requestKey), {
    code: "idempotency_unavailable",
  });
  assert.equal(
    await f.db.prepare("SELECT count(*) AS n FROM recipes").first("n"),
    1,
  );
});
