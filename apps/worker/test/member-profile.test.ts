import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";

test("public bio supports legacy name-only writes, clearing, scoped writes and safe directory responses", async (t) => {
  const f = await circleFixture(t);
  const member = async () =>
    (await (await f.request("/members", "bob")).json()).items.find(
      (item: any) => item.id === f.ids.alice,
    );
  assert.equal((await member()).bio, "");
  const input = {
    display_name: "Alice",
    bio: "  旅行伙伴\n<script>not executed</script>  ",
  };
  assert.equal((await f.request("/me", "alice", "PATCH", input)).status, 200);
  assert.equal((await member()).bio, input.bio.trim());
  assert.deepEqual(Object.keys(await member()).sort(), [
    "avatar_hash",
    "bio",
    "display_name",
    "groups",
    "id",
    "role",
    "visible_share_count",
  ]);
  assert.equal(
    (
      await f.request("/me", "alice", "PATCH", {
        display_name: "Alice renamed",
      })
    ).status,
    200,
  );
  assert.equal((await member()).bio, input.bio.trim());
  for (const bio of ["x".repeat(281), null, 42]) {
    assert.equal(
      (
        await f.request("/me", "alice", "PATCH", {
          display_name: "Invalid",
          bio,
        })
      ).status,
      400,
    );
  }
  assert.equal((await member()).display_name, "Alice renamed");
  const readOnly = await f.createKey("alice", ["members:read"]);
  assert.equal(
    (
      await f.request(
        "/me",
        "",
        "PATCH",
        { display_name: "Wrong", bio: "Wrong" },
        { Authorization: "Bearer " + readOnly.token },
      )
    ).status,
    403,
  );
  const writer = await f.createKey("alice", ["profile:write"]);
  assert.equal(
    (
      await f.request(
        "/me",
        "",
        "PATCH",
        { display_name: "Alice", bio: "x".repeat(280) },
        { Authorization: "Bearer " + writer.token },
      )
    ).status,
    200,
  );
  assert.equal((await member()).bio.length, 280);
  assert.equal(
    (
      await f.request("/me", "alice", "PATCH", {
        display_name: "Alice",
        bio: "",
      })
    ).status,
    200,
  );
  assert.equal((await member()).bio, "");
  const bob = await f.db
    .prepare("SELECT bio FROM members WHERE id=?")
    .bind(f.ids.bob)
    .first();
  assert.ok(bob);
  assert.equal(bob.bio, "");
});

test("public bio migration initializes existing members without changing identity or revision", async (t) => {
  const f = await circleFixture(t);
  const before = (await f.db.prepare("SELECT id,display_name,normalized_email,role,status,revision FROM members ORDER BY id").all()).results;
  await f.db.prepare("ALTER TABLE members DROP COLUMN bio").run();
  const { readFile } = await import("node:fs/promises");
  const sql = await readFile(new URL("../../../packages/database/migrations/0046_member_bio.sql", import.meta.url), "utf8");
  await f.db.prepare(sql).run();
  assert.deepEqual((await f.db.prepare("SELECT id,display_name,normalized_email,role,status,revision FROM members ORDER BY id").all()).results, before);
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM members WHERE bio='' ").first<{ n: number }>())!.n, 4);
  assert.equal((await f.request("/me", "alice", "PATCH", { display_name: "After migration", bio: "Hello" })).status, 200);
});
