import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { RecipeRepository } from "../src/repositories/recipes.ts";
import { seal, unseal } from "../src/crypto/secrets.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";
test("recipe versions append atomically, retain encrypted immutable history and recheck ownership/credentials", async (t) => {
  const f = await circleFixture(t),
    repo = new RecipeRepository(f.env.DB);
  const principal = async (name: string): Promise<Principal> => ({
    id: f.ids[name],
    role: name === "owner" ? "owner" : "member",
    kind: "session",
    hash: await digest(f.cookies[name].split("=")[1]),
    created_at: 100,
  });
  const alice = await principal("alice"),
    bob = await principal("bob"),
    owner = await principal("owner"),
    id = crypto.randomUUID();
  const purpose = (version: number) => `recipe:${alice.id}:${id}:${version}`;
  const first = await seal(
    f.env.DATA_ENCRYPTION_KEY,
    'export default ()=>"synthetic"',
    purpose(1),
  );
  await repo.create(alice, {
    id,
    name: "Personal script",
    kind: "script",
    ciphertext: first,
  });
  for (const p of [bob, owner])
    await assert.rejects(repo.version(p, id, 1), { code: "not_found" });
  const next = await seal(
    f.env.DATA_ENCRYPTION_KEY,
    'export default ()=>"second"',
    purpose(2),
  );
  const outcomes = await Promise.allSettled([
    repo.append(alice, id, 1, next),
    repo.append(alice, id, 1, next),
  ]);
  assert.equal(outcomes.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    await f.db
      .prepare("SELECT revision FROM recipes WHERE id=?")
      .bind(id)
      .first("revision"),
    2,
  );
  assert.equal(
    await f.db
      .prepare("SELECT count(*) AS n FROM recipe_versions WHERE recipe_id=?")
      .bind(id)
      .first("n"),
    2,
  );
  const old = await repo.version(alice, id, 1);
  assert.equal(
    await unseal(
      f.env.DATA_ENCRYPTION_KEY,
      String(old.content_ciphertext),
      purpose(1),
    ),
    'export default ()=>"synthetic"',
  );
  await assert.rejects(
    unseal(
      f.env.DATA_ENCRYPTION_KEY,
      String(old.content_ciphertext),
      purpose(2),
    ),
    { code: "encrypted_data_unavailable" },
  );
  await assert.rejects(
    f.db
      .prepare(
        "UPDATE recipe_versions SET content_ciphertext=? WHERE recipe_id=?",
      )
      .bind(next, id)
      .run(),
    /recipe_version_immutable/,
  );
  await assert.rejects(
    f.db
      .prepare("DELETE FROM recipe_versions WHERE recipe_id=?")
      .bind(id)
      .run(),
    /recipe_version_immutable/,
  );
  await assert.rejects(repo.append(bob, id, 2, next), {
    code: "revision_conflict",
  });
  await f.db
    .prepare("UPDATE sessions SET revoked_at=1 WHERE token_hash=?")
    .bind(alice.hash)
    .run();
  await assert.rejects(repo.version(alice, id, 1), { code: "not_found" });
  await assert.rejects(repo.append(alice, id, 2, next), {
    code: "revision_conflict",
  });
  assert.equal(
    await f.db
      .prepare(
        "SELECT count(*) AS n FROM audit_events WHERE action='recipe.version_uploaded' AND resource_id=?",
      )
      .bind(id)
      .first("n"),
    1,
  );
});
test("recipe storage reads current key scope and resource policy, not cached principal grants", async (t) => {
  const f = await circleFixture(t),
    repo = new RecipeRepository(f.env.DB),
    key = await f.createKey("alice", ["sources:read"]);
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "key",
    hash: await digest(key.token),
    key_id: key.key.id,
    created_at: 100,
  };
  // Internal future recipe scopes only: no public endpoint advertises them yet.
  await f.db
    .prepare(
      "UPDATE api_keys SET scopes=?,resource_policy=json_set(resource_policy,'$.recipes',json(?)) WHERE id=?",
    )
    .bind(
      JSON.stringify(["recipes:read", "recipes:write"]),
      JSON.stringify({ existing_ids: [], allow_create: true }),
      key.key.id,
    )
    .run();
  const id = crypto.randomUUID(),
    ciphertext = await seal(f.env.DATA_ENCRYPTION_KEY, "{}", "fixture");
  await repo.create(p, {
    id,
    name: "Template fixture",
    kind: "template",
    ciphertext,
  });
  assert.equal((await repo.version(p, id, 1)).kind, "template");
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.recipes.existing_ids',json('[]')) WHERE id=?",
    )
    .bind(key.key.id)
    .run();
  await assert.rejects(repo.version(p, id, 1), { code: "not_found" });
  await assert.rejects(repo.append(p, id, 1, ciphertext), {
    code: "revision_conflict",
  });
  await f.db
    .prepare("UPDATE api_keys SET scopes='[]' WHERE id=?")
    .bind(key.key.id)
    .run();
  await assert.rejects(
    repo.create(p, {
      id: crypto.randomUUID(),
      name: "Denied",
      kind: "script",
      ciphertext,
    }),
    { code: "revision_conflict" },
  );
  assert.equal(
    await f.db.prepare("SELECT count(*) AS n FROM recipes").first("n"),
    1,
  );
});
