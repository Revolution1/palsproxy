import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  agentVersion,
  panelVersion,
  checkVersion,
  channelFor,
} from "./release.mts";
import notes from "../apps/web/src/i18n/release-notes.json" with { type: "json" };

test("release versions and notes agree with the checked-out inputs", () => {
  assert.equal(notes[0].version, panelVersion);
  assert.ok(notes[0].en.length);
  assert.equal(notes[0]["zh-CN"].length, notes[0].en.length);
  assert.equal(
    execFileSync(process.execPath, ["tools/agent-version.mjs"], {
      encoding: "utf8",
    }).trim(),
    agentVersion,
  );
  for (const invalid of [
    "1.0",
    "01.0.0",
    "0.1.0-rc.01",
    "0.1.0+build",
    "dev-abc",
    "0.1.0\n",
  ])
    assert.throws(() => checkVersion(invalid));
});

test("only a clean final release with a matching tag or exact pin is stable", () => {
  const sha = "d".repeat(40);
  const tagged = ["v0.2.0"];
  const channel = (tags, pin, branch, dirty = false) =>
    channelFor("0.2.0", "0.1.0", sha, dirty, tags, pin, branch);
  assert.equal(channel([], undefined, "main"), "preview");
  assert.equal(channel(tagged, undefined, "main"), "preview");
  assert.equal(channel(["v0.1.9"]), "preview");
  assert.equal(channel(tagged, undefined, undefined, true), "preview");
  assert.equal(channel(tagged), "stable");
  assert.equal(channel([], "v0.2.0@" + sha, "production"), "stable");
  assert.throws(() => channel([], "v0.2.0@" + "1".repeat(40)));
  assert.throws(() => channel([], "v0.2.0@" + sha, undefined, true));
  assert.throws(() => channelFor("0.2.0", "0.1.1-rc.1", sha, false, tagged));
  assert.equal(
    channelFor("0.2.0-rc.1", "0.1.0", sha, false, ["v0.2.0-rc.1"]),
    "preview",
  );
});
