import test from "node:test";
import assert from "node:assert/strict";
import { readAuthFragment } from "../src/lib/auth-fragment.ts";

test("invitation fragments preserve a single valid token and flag all malformed values for removal", () => {
  const token = "a".repeat(64);
  assert.deepEqual(readAuthFragment("#invite=" + token), {
    invitation: token,
    error: undefined,
    hasAuthFragment: true,
  });
  for (const hash of [
    "#invite=",
    "#invite=short",
    "#invite=" + "g".repeat(64),
    "#invite=" + token + "&invite=" + token,
  ]) {
    assert.deepEqual(readAuthFragment(hash), {
      invitation: undefined,
      error: "invalid_invitation_link",
      hasAuthFragment: true,
    });
  }
});
test("login errors are cleared even when empty while ordinary navigation fragments remain intact", () => {
  assert.equal(readAuthFragment("#login_error=").hasAuthFragment, true);
  assert.equal(
    readAuthFragment("#login_error=oauth_failed").error,
    "oauth_failed",
  );
  assert.deepEqual(readAuthFragment("#/subscriptions"), {
    invitation: undefined,
    error: undefined,
    hasAuthFragment: false,
  });
});
test("join routes validate exactly one secret and reject missing or duplicate invitations", () => {
  const token = "b".repeat(64);
  assert.equal(readAuthFragment("#/join?invite=" + token).invitation, token);
  for (const hash of [
    "#/join",
    "#/join?invite=",
    "#/join?invite=" + token + "&invite=" + token,
  ]) {
    assert.equal(readAuthFragment(hash).error, "invalid_invitation_link");
    assert.equal(readAuthFragment(hash).hasAuthFragment, true);
  }
});
