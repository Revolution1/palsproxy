import { cloudBackup, privateBucket } from "./cloud-backup.mjs";
import { getInstaller } from "../skills/palsproxy-deploy/scripts/get-installer.mjs";
import { buildUpdater } from "./build-updater.mjs";
import { inspectSite, runSite } from "./site-installer.mjs";
import { checkRecord, checkRelease, downloadSite } from "./site-download.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mkdirSync,
  existsSync,
  statSync,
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

function packageFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "site-package-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const release = packageTarget(data, snapshot, dir).info;
  const put = (name, bytes) => writeFileSync(join(dir, name), bytes);
  mkdirSync(join(dir, "assets/downloads/agent"), { recursive: true });
  put("pp.lock.json", snapshot.bytes);
  put("assets/release.json", JSON.stringify(release));
  put(
    "wrangler.template.jsonc",
    JSON.stringify(
      workerTemplate(
        JSON.parse(readFileSync("wrangler.jsonc", "utf8")),
        agent.version,
      ),
    ),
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
      JSON.stringify({
        format: 1,
        wrangler: "1.0.0",
        release,
        files: inventory(dir),
      }),
    );
  return { dir, manifest, put, digestPath, release };
}
test("the standalone verifier rejects tampering, extra files and links", (t) => {
  const { dir, manifest, put, digestPath, release } = packageFixture(t);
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

test("standalone install previews both services and keeps the deployment credential out of the panel", async (t) => {
  const { dir, manifest, release } = packageFixture(t);
  await buildUpdater(join(dir, "updater"));
  manifest();
  const read = (path) => JSON.parse(readFileSync(path, "utf8"));
  const site = {
    dir,
    lock,
    record,
    manifest: verifyPackage(dir),
    template: read(join(dir, "wrangler.template.jsonc")),
    recheck() {},
  };
  const tmp = mkdtempSync(join(tmpdir(), "install-test-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const save = (name, data) =>
    writeFileSync(join(tmp, name), data, { mode: 0o600 });
  save(
    "instance.json",
    JSON.stringify({
      INSTANCE_NAME: "circle",
      CLOUDFLARE_ACCOUNT_ID:
        process.env.CLOUDFLARE_ACCOUNT_ID || "a".repeat(32),
      INSTANCE_ORIGIN: "https://circle.example.invalid",
      INSTANCE_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
      INSTANCE_AUTH: "password",
    }),
  );
  save(
    "install.json",
    JSON.stringify({
      SETUP_SECRET: "1".repeat(64),
      DATA_ENCRYPTION_KEY: "2".repeat(64),
      SUPABASE_SECRET_KEY: "sb_secret_example",
    }),
  );
  save(
    "migration.env",
    "DATABASE_URL=postgresql://postgres:example@db.abcdefghijklmnopqrst.supabase.co:5432/postgres",
  );
  save("supabase-ca.crt", "example");
  const workers = new Map(),
    writes = [],
    files = [];
  let install = true;
  const request = async (url) => {
    const { hostname, pathname } = new URL(url);
    if (hostname === "api.cloudflare.com") {
      const [, name, op] = pathname.match(
        /scripts\/([^/]+)\/(settings|deployments)$/,
      );
      const worker = workers.get(name);
      if (!worker)
        return Response.json({ errors: [{ code: 10007 }] }, { status: 404 });
      return Response.json({
        success: true,
        result:
          op === "settings"
            ? worker
            : {
                deployments: [
                  {
                    created_on: new Date(0).toISOString(),
                    versions: [{ percentage: 100, version_id: worker.id }],
                  },
                ],
              },
      });
    }
    if (hostname.endsWith(".supabase.co"))
      return Response.json({ revision: 1 });
    if (pathname === "/release.json") return Response.json(release);
    if (pathname === "/downloads/agent/release.json")
      return new Response(agentJSON);
    if (pathname === "/api/v1/capabilities")
      return Response.json({
        release: release.version,
        bundled_agent_version: agent.version,
      });
    assert.equal(pathname, "/api/v1/system/status");
    return Response.json({ initialized: !install });
  };
  const run = (_, args) => {
    if (args[0] === "--version") return site.manifest.wrangler;
    const config = read(args[args.indexOf("--config") + 1]);
    if (args.includes("--dry-run")) {
      assert(!args.includes("--secrets-file"));
      return;
    }
    const file = args[args.indexOf("--secrets-file") + 1];
    files.push(file);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    const keys = read(file);
    writes.push({ config, keys });
    const bindings = [
      ...Object.entries(config.vars).map(([name, text]) => ({
        type: "plain_text",
        name,
        text,
      })),
      ...Object.keys(keys).map((name) => ({ type: "secret_text", name })),
      ...(config.services ?? []).map(({ binding, service }) => ({
        type: "service",
        name: binding,
        service,
      })),
      ...(workers
        .get(config.name)
        ?.bindings.filter((b) => b.type === "secret_text") ?? []),
    ];
    workers.set(config.name, { bindings, id: crypto.randomUUID() });
  };
  const work = mkdtempSync(join(tmp, "work-"));
  const execute = (apply, updaterToken = "dedicated") =>
    runSite({
      home: tmp,
      tmp: work,
      site,
      install,
      token: "local",
      updaterToken,
      run,
      request,
      apply,
      database: async () => {
        assert(install);
      },
    });
  await assert.rejects(execute(undefined, "local"), /Separate/);
  await execute();
  workers.set("circle-updater", { bindings: [] });
  await assert.rejects(execute(record.deployment_commit), /occupied/);
  workers.clear();
  assert.equal(writes.length, 0);
  await execute(record.deployment_commit);
  assert.deepEqual(
    writes.map((w) => w.config.name),
    ["circle", "circle-updater", "circle"],
  );
  const [first, updater, panel] = writes;
  assert.equal(first.keys.DEPLOY_TOKEN, undefined);
  assert.equal(updater.config.workers_dev, false);
  assert.equal(updater.config.preview_urls, false);
  assert.equal(updater.keys.DEPLOY_TOKEN, "dedicated");
  assert.deepEqual(Object.keys(updater.keys).sort(), [
    "DEPLOY_TOKEN",
    "SITE_UPGRADE_TOKEN",
  ]);
  assert.match(updater.keys.SITE_UPGRADE_TOKEN, /^[a-f0-9]{64}$/);
  assert.equal(panel.config.keep_vars, true);
  assert.deepEqual(panel.keys, {
    SITE_UPGRADE_TOKEN: updater.keys.SITE_UPGRADE_TOKEN,
  });
  assert(files.every((path) => !existsSync(path)));
  install = false;
  await assert.rejects(execute(record.deployment_commit), /occupied/);
  // An existing verified panel can connect without running a migration or reading first-install secrets.
  workers.delete("circle-updater");
  workers.get("circle").bindings = workers
    .get("circle")
    .bindings.filter((b) => !b.name.startsWith("SITE_UP"));
  rmSync(join(tmp, "install.json"));
  const panelBindings = workers.get("circle").bindings;
  panelBindings.push({ name: "SITE_UPGRADE_HOOK", type: "secret_text" });
  await assert.rejects(execute(record.deployment_commit), /Incompatible/);
  panelBindings.pop();
  await execute(record.deployment_commit);
  assert.equal(writes.length, 5);
});

test("deploy Skill only hands off the attested installer for the pinned lock", (t) => {
  const archive = packageName(record);
  const name = archive.replace(".tar.gz", "-installer.mjs");
  const release = {
    tag_name: "v" + record.panel.version,
    draft: false,
    prerelease: false,
    assets: [name, archive].map((name) => ({
      name,
      state: "uploaded",
      digest: "sha256:" + sha256(name),
    })),
  };
  let cwd,
    proofs = 0;
  function get({
    catalog = data,
    bytes = name,
    valid = true,
    manifest = snapshot.bytes,
  } = {}) {
    return getInstaller((cmd, args, options) => {
      cwd = options.cwd;
      assert.equal(cmd, "gh");
      assert.equal(options.env.PP_UPDATER_DEPLOY_TOKEN, undefined);
      if (args[0] === "api") {
        if (args[1].includes("pp.recommended.json?ref=main"))
          return JSON.stringify(catalog);
        if (args[1].includes("pp.lock.json?ref=" + record.deployment_commit))
          return manifest;
        assert(args[1].endsWith("/releases/tags/" + release.tag_name));
        return JSON.stringify(release);
      }
      if (args[0] === "release") {
        assert.equal(args.at(-1), name);
        return writeFileSync(join(cwd, name), bytes);
      }
      assert.deepEqual(args.slice(0, 3), ["attestation", "verify", name]);
      assert.equal(
        args[args.indexOf("--signer-workflow") + 1],
        "Revolution1/palsproxy/.github/workflows/site-package.yml",
      );
      assert.equal(args[args.indexOf("--source-ref") + 1], "refs/heads/main");
      assert(args.includes("--deny-self-hosted-runners"));
      proofs++;
      if (!valid) throw Error("private error");
    });
  }
  assert.throws(
    () => get({ catalog: { ...data, recommended: null } }),
    /Recommendation/,
  );
  assert.throws(
    () => get({ manifest: JSON.stringify({ ...lock, schema: 2 }) }),
    /lock digest/,
  );
  assert.throws(() => get({ bytes: "tampered" }), /verification failed/);
  assert.equal(proofs, 0);
  assert.throws(() => get({ valid: false }), /verification failed/);
  assert.equal(existsSync(cwd), false);
  const result = get();
  const verified = cwd;
  t.after(() => rmSync(verified, { recursive: true, force: true }));
  assert.equal(proofs, 2);
  assert.equal(result.deployment_commit, record.deployment_commit);
  assert.equal(readFileSync(result.installer, "utf8"), name);
  release.assets.pop();
  assert.throws(() => get(), /unavailable/);
});
