import test from "node:test";
import assert from "node:assert/strict";
import { encode, decode } from "fast-png";
import { circleFixture } from "./fixtures/circle.ts";

const image = (value = 128) =>
  Buffer.from(
    encode({
      width: 2,
      height: 2,
      data: new Uint8Array(16).fill(value),
      channels: 4,
      text: { Private: "metadata must be removed" },
    }),
  ).toString("base64");

test("avatar updates atomically with public profile, is member-only, scoped and cleaned on replacement/removal", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const member = async () =>
    (await (await f.request("/members?q=alice", "bob")).json()).items[0];
  const path = (hash: string) => `/members/${f.ids.alice}/avatar/${hash}`;
  assert.equal((await member()).avatar_hash, null);
  assert.equal(
    (
      await f.request("/me", "alice", "PATCH", {
        display_name: "alice",
        bio: "Photo",
        avatar_png: image(),
      })
    ).status,
    200,
  );
  const hash = (await member()).avatar_hash;
  assert.match(hash, /^[a-f0-9]{64}$/);
  const response = await f.request(path(hash), "bob");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  const decoded = decode(new Uint8Array(await response.arrayBuffer()));
  assert.deepEqual(decoded.text, {});
  assert.equal(decoded.width, 2);
  assert.equal((await f.request(path(hash), "")).status, 401);
  const key = await f.createKey("alice", ["profile:write"]);
  assert.equal(
    (
      await f.request(path(hash), "", "GET", undefined, {
        Authorization: "Bearer " + key.token,
      })
    ).status,
    403,
  );
  const reader = await f.createKey("bob", ["members:read"]);
  assert.equal(
    (
      await f.request(path(hash), "", "GET", undefined, {
        Authorization: "Bearer " + reader.token,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await f.request("/me", "alice", "PATCH", {
        display_name: "alice",
        bio: "Changed",
      })
    ).status,
    200,
  );
  assert.equal((await member()).avatar_hash, hash);
  assert.equal(
    (
      await f.request(
        "/me",
        "",
        "PATCH",
        { display_name: "alice", avatar_png: image(255) },
        { Authorization: "Bearer " + key.token },
      )
    ).status,
    200,
  );
  const newHash = (await member()).avatar_hash;
  assert.notEqual(newHash, hash);
  assert.equal((await f.request(path(hash), "bob")).status, 404);
  assert.equal(
    (await f.db
      .prepare("SELECT count(*) AS n FROM member_avatars")
      .first<{ n: number }>())!.n,
    1,
  );
  assert.equal(
    (
      await f.request("/me", "alice", "PATCH", {
        display_name: "alice",
        avatar_png: null,
      })
    ).status,
    200,
  );
  assert.equal((await member()).avatar_hash, null);
  assert.equal((await f.request(path(newHash), "bob")).status, 404);
  assert.equal(
    (await f.db
      .prepare("SELECT count(*) AS n FROM member_avatars")
      .first<{ n: number }>())!.n,
    0,
  );
  const spec = await (await f.request("/openapi.json", "")).json();
  assert.ok(
    spec.paths["/api/v1/members/{id}/avatar/{hash}"].get.responses["200"]
      .content["image/png"],
  );
});

test("invalid or oversized avatar never partially updates profile; disabled owners lose image visibility", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  for (const avatar of [
    "not base64",
    Buffer.from("<svg><script/></svg>").toString("base64"),
    image().slice(0, -8),
    "AAAA".repeat(45000),
    Buffer.from(
      encode({
        width: 257,
        height: 1,
        channels: 4,
        data: new Uint8Array(257 * 4),
      }),
    ).toString("base64"),
  ]) {
    const response = await f.request("/me", "alice", "PATCH", {
      display_name: "must not save",
      bio: "must not save",
      avatar_png: avatar,
    });
    assert.ok([400, 413].includes(response.status));
    const row = await f.db
      .prepare("SELECT display_name,bio,avatar_hash FROM members WHERE id=?")
      .bind(f.ids.alice)
      .first();
    assert.deepEqual(row, {
      display_name: "alice",
      bio: "",
      avatar_hash: null,
    });
  }
  await f.request("/me", "alice", "PATCH", {
    display_name: "alice",
    avatar_png: image(),
  });
  const row = await f.db
    .prepare("SELECT avatar_hash FROM members WHERE id=?")
    .bind(f.ids.alice)
    .first<{ avatar_hash: string }>();
  await f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(f.ids.alice)
    .run();
  assert.equal(
    (
      await f.request(
        `/members/${f.ids.alice}/avatar/${row!.avatar_hash}`,
        "bob",
      )
    ).status,
    404,
  );
});

test("avatar migration preserves existing members and sessions with an empty image store", async (t) => {
  const f = await circleFixture(t);
  const before = (
    await f.db
      .prepare(
        "SELECT id,display_name,bio,role,status,revision FROM members ORDER BY id",
      )
      .all()
  ).results;
  const sessions = (
    await f.db.prepare("SELECT * FROM sessions ORDER BY token_hash").all()
  ).results;
  await f.db.prepare("DROP TABLE member_avatars").run();
  await f.db.prepare("ALTER TABLE members DROP COLUMN avatar_hash").run();
  const { readFile } = await import("node:fs/promises");
  const { migrationStatements } =
    await import("./fixtures/migration-statements.ts");
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0047_member_avatar.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(sql))
    await f.db.prepare(statement).run();
  assert.deepEqual(
    (
      await f.db
        .prepare(
          "SELECT id,display_name,bio,role,status,revision FROM members ORDER BY id",
        )
        .all()
    ).results,
    before,
  );
  assert.deepEqual(
    (await f.db.prepare("SELECT * FROM sessions ORDER BY token_hash").all())
      .results,
    sessions,
  );
  const directory = await (await f.request("/members", "alice")).json();
  assert.ok(
    directory.items.every((member: any) => member.avatar_hash === null),
  );
  assert.equal(
    (
      await f.request("/me", "alice", "PATCH", {
        display_name: "alice",
        avatar_png: image(),
      })
    ).status,
    200,
  );
});

test("PNG validation bounds inflated data before the codec and rejects corrupted checksums", async () => {
  const { prepareMemberAvatar } =
    await import("../src/services/member-avatar.ts");
  const { crc32, deflateSync } = await import("node:zlib");
  const original = Buffer.from(image(), "base64");
  const compressed = deflateSync(new Uint8Array(1024 * 1024));
  const chunk = Buffer.alloc(compressed.length + 12);
  chunk.writeUInt32BE(compressed.length);
  chunk.write("IDAT", 4);
  compressed.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  const bomb = Buffer.concat([
    original.subarray(0, 33),
    chunk,
    original.subarray(-12),
  ]);
  await assert.rejects(
    prepareMemberAvatar(bomb.toString("base64")),
    (error: any) => error.code === "invalid_avatar",
  );
  original[29] ^= 1;
  await assert.rejects(
    prepareMemberAvatar(original.toString("base64")),
    (error: any) => error.code === "invalid_avatar",
  );
});
