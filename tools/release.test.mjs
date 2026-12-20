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
  agentFiles,
  verifyAgent,
  panelVersion,
  checkVersion,
  channelFor,
} from "./release.mts";
import {
  deployment,
  lockPath,
  parseLock,
  productionLock,
  published,
  sitePath,
} from "./deployment.mjs";
import notes from "../apps/web/src/i18n/release-notes.json" with { type: "json" };

test("release metadata uses the Actions token only in CI and rejects redirects", async (t) => {
  const env = {
    GITHUB_ACTIONS: process.env.GITHUB_ACTIONS,
    GH_TOKEN: process.env.GH_TOKEN,
  };
  t.after(() => {
    for (const [k, v] of Object.entries(env)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  process.env.GH_TOKEN = "example";
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(
      url,
      "https://api.github.com/repos/Revolution1/palsproxy/releases/tags/v0.1.1",
    );
    assert.equal(options.redirect, "error");
    requests.push(options.headers.Authorization);
    const response = Response.json({
      tag_name: "v0.1.1",
      draft: false,
      prerelease: false,
      assets: [],
    });
    return Object.defineProperty(response, "url", { value: url });
  });
  process.env.GITHUB_ACTIONS = "false";
  await published("v0.1.1");
  process.env.GITHUB_ACTIONS = "true";
  await published("v0.1.1");
  assert.deepEqual(requests, [undefined, "Bearer example"]);
});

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

test("only a clean final component release with its tag is stable", () => {
  const tagged = ["v0.2.0"];
  const channel = (tags, branch, dirty = false) =>
    channelFor("0.2.0", "0.1.0", dirty, tags, branch);
  assert.equal(channel([], "main"), "preview");
  assert.equal(channel(tagged, "main"), "preview");
  assert.equal(channel(["v0.1.9"]), "preview");
  assert.equal(channel(tagged, undefined, true), "preview");
  assert.equal(channel(tagged), "stable");
  assert.throws(() => channelFor("0.2.0", "0.1.1-rc.1", false, tagged));
  assert.equal(
    channelFor("0.2.0-rc.1", "0.1.0", false, ["v0.2.0-rc.1"]),
    "preview",
  );
});

test("a deployment advances exactly one stable component and locks all six assets", () => {
  const first = { version: "0.1.1", commit: "a".repeat(40) };
  const second = { version: "0.1.2", commit: "b".repeat(40) };
  const lock = {
    schema: 1,
    from: { panel: first, agent: first },
    panel: first,
    agent: second,
    sha256: Object.fromEntries(agentFiles.map((key) => [key, "d".repeat(64)])),
  };
  const read = (change) => parseLock(JSON.stringify({ ...lock, ...change }));
  assert.deepEqual(read({}), lock);
  assert.deepEqual(read({ panel: second, agent: first }).agent, first);
  for (const change of [
    { schema: 2 },
    { release: "latest" },
    { agent: first },
    { panel: second },
    { agent: { ...second, version: "0.1.2-rc.1" } },
    { agent: { ...second, version: "0.1.0" } },
    { agent: { ...second, version: first.version } },
    { agent: { ...second, commit: "abc" } },
    { sha256: { ...lock.sha256, "install.sh": undefined } },
    { sha256: { ...lock.sha256, "release.json": "bad" } },
    { INSTANCE_NAME: "example" },
  ])
    assert.throws(() => read(change));
});

test("locked builds identify the Git checkout and the exact manifest without a deployment tag", () => {
  const target = deployment(true);
  const bytes = readFileSync(target.custom ? sitePath : lockPath);
  const lock = parseLock(bytes);
  assert.equal(
    target.info.deployment_commit,
    execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  );
  assert.equal(
    target.info.deployment_sha256,
    createHash("sha256").update(bytes).digest("hex"),
  );
  assert.equal(target.info.commit, lock.panel.commit);
  assert.equal(target.info.agent_commit, lock.agent.commit);
  assert.equal("deployment" in target.info, false);
  assert.equal("release" in lock, false);
  for (const ref of ["main", "latest", "HEAD", "origin/production", "abc1234"])
    assert.throws(() => productionLock(ref), /full production commit/);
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
  const hashes = Object.fromEntries(
    agentFiles.map((name) => [
      name,
      createHash("sha256")
        .update(readFileSync(join(dir, name)))
        .digest("hex"),
    ]),
  );
  verifyAgent(dir, meta, true, hashes);
  assert.throws(
    () =>
      verifyAgent(dir, meta, true, { ...hashes, "install.sh": "a".repeat(64) }),
    /digest/,
  );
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
