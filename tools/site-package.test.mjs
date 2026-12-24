import { cloudBackup, privateBucket } from "./cloud-backup.mjs";
import { inspectSite, runSite } from "./site-installer.mjs";
import { checkRecord, checkRelease, downloadSite } from "./site-download.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packageName, packageTarget, workerTemplate } from "./site-package.mjs";
import { inventory, sha256, verifyPackage } from "./site-package-verify.mjs";
import { describeDeployment } from "./recommendations.mjs";
import { agentFiles } from "./release.mts";

const agent = { version: "1.0.1", commit: "a".repeat(40) };
const agentJSON = JSON.stringify({
  ...agent,
  channel: "stable",
  sha256: Object.fromEntries(
    ["amd64", "arm64"].map((arch) => [
      arch,
      sha256("test palsproxy-agent-linux-" + arch + ".tar.gz"),
    ]),
  ),
});
const payload = (name) =>
  name === "release.json" ? agentJSON : "test " + name;
const lock = {
  schema: 1,
  agent,
  panel: { version: "1.0.2", commit: "b".repeat(40) },
  from: { agent, panel: { version: "1.0.1", commit: "c".repeat(40) } },
  sha256: Object.fromEntries(
    agentFiles.map((name) => [name, sha256(payload(name))]),
  ),
};
const snapshot = {
  commit: "d".repeat(40),
  bytes: Buffer.from(JSON.stringify(lock)),
};
const record = describeDeployment(snapshot);
const data = { schema: 1, recommended: snapshot.commit, deployments: [record] };
test("packages identify one approved production pair even when a trial is newer", () => {
  const { info } = packageTarget(data, snapshot, "isolated");
  assert.equal(info.deployment_commit, snapshot.commit);
  assert.equal(info.commit, lock.panel.commit);
  assert.equal(info.agent_commit, agent.commit);
  assert.equal(
    packageName(record),
    "palsproxy-v1.0.2-agent-v1.0.1-" + sha256(snapshot.bytes) + ".tar.gz",
  );
  for (const invalid of [
    { ...data, recommended: null },
    { ...data, deployments: [{ ...record, withdrawn: { en: "stop" } }] },
    {
      ...data,
      deployments: [{ ...record, deployment_sha256: "0".repeat(64) }],
    },
  ])
    assert.throws(() => packageTarget(invalid, snapshot, "isolated"));
  assert.throws(() =>
    packageTarget(data, { ...snapshot, commit: "e".repeat(40) }, "isolated"),
  );
});

test("the generic template keeps the Worker bindings but rejects site-specific settings", () => {
  const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
  const result = workerTemplate(config, agent.version);
  assert.equal(result.vars.BUNDLED_AGENT_VERSION, agent.version);
  assert.equal(result.no_bundle, true);
  assert.equal(result.assets.directory, "./assets");
  assert.deepEqual(result.durable_objects, config.durable_objects);
  assert.deepEqual(result.triggers, config.triggers);
  assert.throws(() =>
    workerTemplate({ ...config, routes: ["example.invalid"] }),
  );
  assert.throws(() =>
    workerTemplate({
      ...config,
      vars: { ...config.vars, SETUP_SECRET: "example" },
    }),
  );
});

test("the standalone verifier rejects tampering, extra files and links", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "site-package-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const release = packageTarget(data, snapshot, dir).info;
  const put = (name, bytes) => writeFileSync(join(dir, name), bytes);
  mkdirSync(join(dir, "assets/downloads/agent"), { recursive: true });
  put("pp.lock.json", snapshot.bytes);
  put("assets/release.json", JSON.stringify(release));
  put(
    "wrangler.template.jsonc",
    JSON.stringify({ vars: { BUNDLED_AGENT_VERSION: agent.version } }),
  );
  for (const name of agentFiles)
    put("assets/downloads/agent/" + name, payload(name));
  function digestPath(arch) {
    const file = "palsproxy-agent-linux-" + arch + ".tar.gz";
    const folder = "assets/downloads/agent/sha256/" + lock.sha256[file];
    mkdirSync(join(dir, folder), { recursive: true });
    return folder + "/" + file;
  }
  for (const arch of ["amd64", "arm64"])
    put(digestPath(arch), payload("palsproxy-agent-linux-" + arch + ".tar.gz"));
  const manifest = () =>
    put(
      "manifest.json",
      JSON.stringify({ format: 1, release, files: inventory(dir) }),
    );
  manifest();
  assert.deepEqual(verifyPackage(dir).release, release);
  put(digestPath("arm64"), "changed");
  manifest();
  assert.throws(() => verifyPackage(dir), /Agent digest path/);
  put(digestPath("arm64"), payload("palsproxy-agent-linux-arm64.tar.gz"));
  manifest();
  put("assets/downloads/agent/install.sh", "changed");
  assert.throws(() => verifyPackage(dir), /manifest/);
  manifest();
  assert.throws(() => verifyPackage(dir), /Agent asset/);
  put("added.txt", "extra");
  assert.throws(() => verifyPackage(dir), /manifest/);
  symlinkSync("pp.lock.json", join(dir, "link"));
  assert.throws(() => verifyPackage(dir), /Unexpected package entry/);
});

test("installer refuses stale approval, stopped recommendations and an occupied site", async () => {
  const template = workerTemplate(
    JSON.parse(readFileSync("wrangler.jsonc", "utf8")),
    agent.version,
  );
  const site = { record, lock, template };
  assert.throws(() => checkRecord({ ...data, recommended: null }));
  assert.throws(() =>
    checkRecord({
      ...data,
      deployments: [{ ...record, withdrawn: { en: "stop" } }],
    }),
  );
  assert.throws(() =>
    checkRecord(data, { ...record, deployment_sha256: "0".repeat(64) }),
  );
  await assert.rejects(runSite({ site, apply: "0".repeat(40) }), /changed/);
  await assert.rejects(
    inspectSite(
      site,
      {
        CLOUDFLARE_ACCOUNT_ID:
          process.env.CLOUDFLARE_ACCOUNT_ID || "a".repeat(32),
        INSTANCE_NAME: "circle",
        INSTANCE_ORIGIN: "https://circle.example.invalid",
        INSTANCE_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
      },
      "example",
      true,
      async () => Response.json({ success: true, result: { bindings: [] } }),
    ),
    /already exists/,
  );
});

test("no extraction or code execution before both digest and workflow provenance pass", (t) => {
  const name = packageName(record);
  const tmp = mkdtempSync(join(tmpdir(), "pp-offline-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const release = {
    tag_name: "v" + record.panel.version,
    draft: false,
    prerelease: false,
    assets: [
      { name, state: "uploaded", digest: "sha256:" + sha256("archive") },
    ],
  };
  assert.throws(() => checkRelease(record, { ...release, prerelease: true }));
  for (const bytes of ["tampered", "archive"]) {
    assert.throws(
      () =>
        downloadSite(tmp, (cmd, args) => {
          assert.equal(cmd, "gh");
          if (args[0] === "api")
            return JSON.stringify(
              args[1].includes("contents/") ? data : release,
            );
          if (args[0] === "release")
            return writeFileSync(join(tmp, name), bytes);
          assert.deepEqual(args.slice(0, 3), ["attestation", "verify", name]);
          assert.equal(
            args[args.indexOf("--source-ref") + 1],
            "refs/heads/main",
          );
          assert.equal(
            args[args.indexOf("--signer-workflow") + 1],
            "Revolution1/palsproxy/.github/workflows/site-package.yml",
          );
          throw Error("untrusted workflow");
        }),
      bytes === "archive" ? /untrusted workflow/ : /checksum mismatch/,
    );
  }
});

test("cloud maintenance requires a reviewed source and an independently private bucket", async () => {
  const state = { live: lock.from, worker: "source" };
  assert.throws(
    () => cloudBackup({ state, site: { record } }),
    /No reviewed cloud path/,
  );
  const account = "a".repeat(32);
  const check = (enabled, domains) =>
    privateBucket(
      account,
      "example-bucket",
      "example",
      async (url, options) => {
        assert.equal(options.redirect, "error");
        return Response.json({
          success: true,
          result: url.endsWith("/managed") ? { enabled } : { domains },
        });
      },
    );
  await check(false, []);
  await assert.rejects(check(true, []));
  await assert.rejects(check(false, [{ domain: "example.invalid" }]));
  await assert.rejects(check(false, undefined));
});
