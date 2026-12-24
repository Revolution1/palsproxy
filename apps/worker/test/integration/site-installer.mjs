// Only invoked against the disposable TLS database and an archive built by this checkout.
import { rehearseCloud } from "../fixtures/cloud-upgrade.mjs";
import { restoreTestBackup } from "../fixtures/restore-postgres.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  readdirSync,
  existsSync,
} from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { parseEnv } from "node:util";
import { describeDeployment } from "../../../../tools/recommendations.mjs";
import { downloadSite } from "../../../../tools/site-download.mjs";
import { packageName, sha256 } from "../../../../tools/site-package-verify.mjs";
import { runSite } from "../../../../tools/site-installer.mjs";
import { prepareLocalDatabase } from "../../../../tools/installer-database.mjs";

process.umask(0o077);
const [archive, bundle] = process.argv.slice(2).map((p) => resolve(p));
const envFile = process.env.PALSPROXY_TEST_POSTGRES_ENV;
const source = {
  url: parseEnv(readFileSync(envFile, "utf8")).DATABASE_URL,
  ca: readFileSync(join(dirname(envFile), "supabase-ca.crt"), "utf8"),
};
assert.equal(new URL(source.url).hostname, "127.0.0.1");
const tmp = mkdtempSync(join(tmpdir(), "pp-test-"));
const home = join(tmp, "circle");
const local = {
  cwd: tmp,
  env: { HOME: tmp, PATH: join(tmp, "no-git"), WRANGLER_SEND_METRICS: "false" },
  encoding: "utf8",
  stdio: "pipe",
};
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
try {
  execFileSync(process.execPath, [bundle, "init", home, "password"], local);
  const project = "abcdefghijklmnopqrst";
  const settings = {
    ...read(join(home, "instance.json")),
    INSTANCE_SUPABASE_URL: "https://" + project + ".supabase.co",
    INSTANCE_ORIGIN: "https://circle.example.invalid",
    CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
    INSTANCE_NAME: "circle",
  };
  writeFileSync(join(home, "instance.json"), JSON.stringify(settings));
  writeFileSync(
    join(home, "migration.env"),
    "DATABASE_URL=postgresql://postgres:example@db." +
      project +
      ".supabase.co:5432/postgres",
  );
  writeFileSync(join(home, "supabase-ca.crt"), source.ca);
  const secrets = join(home, "install.json");
  writeFileSync(
    secrets,
    JSON.stringify({
      ...read(secrets),
      SUPABASE_SECRET_KEY: "sb_secret_example",
    }),
  );
  const member = (name) => execFileSync("tar", ["-xOzf", archive, "./" + name]);
  const record = describeDeployment({
    bytes: member("pp.lock.json"),
    commit: JSON.parse(member("assets/release.json")).deployment_commit,
  });
  const name = packageName(record),
    digest = "sha256:" + sha256(readFileSync(archive));
  const site = downloadSite(tmp, (cmd, args, options) => {
    if (cmd === "tar") return execFileSync(cmd, args, options);
    assert.equal(cmd, "gh");
    if (args[0] === "api")
      return JSON.stringify(
        args[1].includes("contents/")
          ? {
              schema: 1,
              deployments: [record],
              recommended: record.deployment_commit,
            }
          : {
              tag_name: "v" + record.panel.version,
              draft: false,
              prerelease: false,
              assets: [{ name, digest, state: "uploaded" }],
            },
      );
    if (args[0] === "release") return copyFileSync(archive, join(tmp, name));
    assert.equal(args[0], "attestation");
  });
  let install = true,
    published = false,
    uploads = 0;
  const request = async (url) => {
    const { hostname, pathname } = new URL(url);
    const pair = published ? record : record.from;
    if (hostname === "api.cloudflare.com") {
      if (pathname.endsWith("/domains/managed"))
        return Response.json({ success: true, result: { enabled: false } });
      if (pathname.endsWith("/domains/custom"))
        return Response.json({ success: true, result: { domains: [] } });
      if (pathname.endsWith("/deployments"))
        return Response.json({
          success: true,
          result: {
            deployments: [
              {
                created_on: new Date(0).toISOString(),
                versions: [
                  { percentage: 100, version_id: published ? "new" : "old" },
                ],
              },
            ],
          },
        });
      if (install)
        return Response.json({ errors: [{ code: 10007 }] }, { status: 404 });
      const vars = {
        ...site.template.vars,
        APP_ORIGIN: settings.INSTANCE_ORIGIN,
        SUPABASE_URL: settings.INSTANCE_SUPABASE_URL,
        BUNDLED_AGENT_VERSION: pair.agent.version,
        AUTH_CONFIG_REVISION: "9",
        AUTH_GITHUB_ENABLED: "false",
        AUTH_EMAIL_PASSWORD_ENABLED: "true",
        AGENT_ROLLOUT_ENABLED: "true",
      };
      const bindings = Object.entries(vars).map(([name, text]) => ({
        name,
        text,
        type: "plain_text",
      }));
      for (const name of ["SUPABASE_SECRET_KEY", "DATA_ENCRYPTION_KEY"])
        bindings.push({ name, type: "secret_text" });
      return Response.json({ success: true, result: { bindings } });
    }
    if (hostname === project + ".supabase.co")
      return Response.json({ revision: 1 });
    assert.equal(hostname, "circle.example.invalid");
    if (pathname === "/release.json")
      return Response.json({
        ...site.manifest.release,
        ...pair.panel,
        agent_version: pair.agent.version,
        agent_commit: pair.agent.commit,
      });
    if (pathname === "/downloads/agent/release.json")
      return Response.json({ ...pair.agent, channel: "stable" });
    if (pathname === "/api/v1/capabilities")
      return Response.json({
        release: pair.panel.version,
        bundled_agent_version: pair.agent.version,
      });
    assert.equal(pathname, "/api/v1/system/status");
    return Response.json({ initialized: !install });
  };
  const run = (cwd, args) => {
    if (args[0] === "--version" || args.includes("--dry-run"))
      return execFileSync(
        process.execPath,
        [resolve("node_modules/wrangler/bin/wrangler.js"), ...args],
        local,
      );
    const config = read(args[args.indexOf("--config") + 1]);
    assert.equal(config.routes[0].pattern, "circle.example.invalid");
    assert.equal(config.vars.AUTH_CONFIG_REVISION, install ? "1" : "9");
    assert.equal(args.includes("--secrets-file"), install);
    if (!install) assert.equal(config.keep_vars, true);
    published = true;
    uploads++;
  };
  const apply = record.deployment_commit;
  const execute = (pin) =>
    runSite({
      home,
      tmp,
      site,
      install,
      apply: pin,
      token: "example",
      request,
      run,
      database: (options) => prepareLocalDatabase({ ...options, source }),
    });
  await execute();
  assert.equal(uploads, 0);
  await execute(apply);
  assert.equal(uploads, 1);
  assert(!existsSync(join(home, "install.pending")));
  rmSync(secrets);
  install = false;
  published = false;
  rmSync(join(tmp, "database.env"));
  rmSync(join(tmp, "supabase-ca.crt"));
  await execute(apply);
  assert.equal(uploads, 2);
  await execute(apply);
  assert.equal(uploads, 2);
  if (record.panel.commit !== record.from.panel.commit) {
    const backup = readdirSync(home).find((f) => f.endsWith(".bin"));
    assert(backup);
    execFileSync(process.execPath, [bundle, "unpack", home, backup], {
      ...local,
      env: { ...local.env, PATH: process.env.PATH },
    });
    const dir = join(home, backup + ".restore");
    const restored = read(join(dir, "metadata.json"));
    assert.equal(restored.rpc.marker, "palsproxy identity v1 palsproxy");
    const version = restoreTestBackup({
      url: source.url,
      path: envFile,
      dir,
      restored,
    });
    assert.equal(
      Number(version),
      Object.keys(site.manifest.files).filter((name) =>
        name.startsWith("packages/database/postgres/migrations/"),
      ).length,
    );
    console.log("Restored isolated database and RPC at migration", version);
    published = false;
    await rehearseCloud({
      source,
      site,
      home,
      tmp,
      request,
      run,
      settings,
      bundle,
    });
    assert.equal(uploads, 3);
  } else assert(!existsSync(join(home, "backup.key")));
  console.log(
    "Verified installer with real PostgreSQL, local Wrangler dry run and simulated remote services",
  );
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
