import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import agentNotes from "../apps/agent/release-notes.json" with { type: "json" };
import { execFileSync } from "node:child_process";
import {
  agentVersion,
  agentTag,
  panelPin,
  verifyAgent,
  panelVersion,
  checkVersion,
  channelFor,
} from "./release.mts";
import notes from "../apps/web/src/i18n/release-notes.json" with { type: "json" };

test("release versions and notes agree with the checked-out inputs", () => {
  assert.equal(agentNotes.version, agentVersion);
  assert.ok(agentNotes.en.length);
  assert.equal(agentNotes["zh-CN"].length, agentNotes.en.length);
  assert.equal(agentTag, "agent-v" + agentVersion);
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

test("Agent staging pins one final PP tag and its complete commit", () => {
  const commit = "a".repeat(40);
  assert.equal(panelPin(undefined), undefined);
  assert.deepEqual(panelPin("v1.0.0@" + commit), {
    tag: "v1.0.0",
    version: "1.0.0",
    commit,
  });
  for (const value of [
    "",
    "main",
    "v1.0.0",
    "v1.0.0@abc",
    "agent-v1.0.0@" + commit,
    "v01.0.0@" + commit,
    "v1.0.0-rc.1@" + commit,
  ])
    assert.throws(() => panelPin(value));
});

test("standalone and site copies verify the Agent revision and all delivered assets", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pp-assets-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const meta = { version: "1.1.2", channel: "stable", commit: "a".repeat(40) };
  const sha256 = {};
  const sums = [];
  for (const arch of ["amd64", "arm64", "source"]) {
    const name =
      "palsproxy-agent-" +
      (arch === "source" ? arch : "linux-" + arch) +
      ".tar.gz";
    const digest = createHash("sha256").update(arch).digest("hex");
    sha256[arch] = digest;
    sums.push(digest + "  " + name);
    writeFileSync(join(dir, name), arch);
    if (arch !== "source") {
      const sub = join(dir, "sha256", digest);
      mkdirSync(sub, { recursive: true });
      writeFileSync(join(sub, name), arch);
    }
  }
  writeFileSync(join(dir, "SHA256SUMS"), sums.join("\n") + "\n");
  const installer = readFileSync("tools/install-agent.sh", "utf8")
    .replaceAll("@AMD64@", sha256.amd64)
    .replaceAll("@ARM64@", sha256.arm64);
  writeFileSync(join(dir, "install.sh"), installer);
  writeFileSync(join(dir, "release.json"), JSON.stringify({ ...meta, sha256 }));
  verifyAgent(dir, meta, true);
  for (const wrong of [
    { version: "1.1.1" },
    { channel: "preview" },
    { commit: "b".repeat(40) },
  ])
    assert.throws(
      () => verifyAgent(dir, { ...meta, ...wrong }),
      /revision mismatch/,
    );
  writeFileSync(
    join(dir, "sha256", sha256.arm64, "palsproxy-agent-linux-arm64.tar.gz"),
    "changed",
  );
  verifyAgent(dir, meta);
  assert.throws(() => verifyAgent(dir, meta, true), /checksum/);
  writeFileSync(join(dir, "install.sh"), installer + "extra");
  assert.throws(() => verifyAgent(dir, meta), /installer/);
  writeFileSync(join(dir, "install.sh"), installer);
  writeFileSync(join(dir, "palsproxy-agent-source.tar.gz"), "changed");
  assert.throws(() => verifyAgent(dir, meta), /checksum/);
});
