import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { describeDevice } from "../src/services/sessions.ts";

test("only numeric GitHub bindings supply a read-only avatar to members", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const profile = async () =>
    await (await f.request("/members/" + f.ids.alice, "bob")).json();
  assert.equal((await profile()).avatar_url, null);
  await f.db
    .prepare("INSERT INTO member_identities VALUES('github','12345',?)")
    .bind(f.ids.alice)
    .run();
  const url = "https://avatars.githubusercontent.com/u/12345?s=128";
  assert.equal((await profile()).avatar_url, url);
  assert.equal(
    (await (await f.request("/auth/session", "alice")).json()).session.member
      .avatar_url,
    url,
  );
  for (const field of [
    { avatar_png: null },
    { avatar_url: "https://invalid.example" },
  ]) {
    assert.equal(
      (
        await f.request("/me", "alice", "PATCH", {
          display_name: "attempt",
          ...field,
        })
      ).status,
      400,
    );
  }
  assert.equal((await profile()).display_name, "alice");
  assert.equal(
    (
      await f.request(
        "/members/" + f.ids.alice + "/avatar/" + "a".repeat(64),
        "bob",
      )
    ).status,
    404,
  );
  await f.db
    .prepare(
      "UPDATE member_identities SET provider_user_id='../bad' WHERE member_id=?",
    )
    .bind(f.ids.alice)
    .run();
  assert.equal((await profile()).avatar_url, null);
});

test("sign-in labels exclude client versions and unrecognized details", () => {
  assert.equal(
    describeDevice("Macintosh Chrome/100 Safari/2 Edg/200"),
    "Edge · macOS",
  );
  assert.equal(describeDevice("Linux Android Chrome/29"), "Chrome · Android");
  assert.equal(describeDevice("unrecognized user agent"), null);
});
