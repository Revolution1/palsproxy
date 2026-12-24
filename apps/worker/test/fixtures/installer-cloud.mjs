import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { inventory, sha256 } from "../../../../tools/site-package-verify.mjs";
import { workerTemplate } from "../../../../tools/site-package.mjs";
import { inspectSite, runSite } from "../../../../tools/site-installer.mjs";
import { describeDeployment } from "../../../../tools/recommendations.mjs";
import { agentFiles } from "../../../../tools/release.mts";

export const ref = "abcdefghijklmnopqrst";
export const form = {
  account: "a".repeat(32),
  worker: "circle",
  origin: "https://circle.example.workers.dev",
  secret: "sb_secret_example",
  github: "example",
  githubSecret: "example",
};
export const env = {
  PP_CF_CLIENT_ID: "example",
  PP_CF_WRITE_SCOPE: "workers-example.write",
  PP_CF_READ_SCOPE: "workers-example.read",
  PP_SUPABASE_INSTALL_ID: "install",
  PP_SUPABASE_INSTALL_SECRET: "private",
  PP_SUPABASE_ADOPT_ID: "adopt",
  PP_SUPABASE_ADOPT_SECRET: "private",
};

export function installerCloud(install) {
  const tmp = mkdtempSync(join(tmpdir(), "pp-wizard-")),
    dir = join(tmp, "package"),
    home = join(tmp, "site");
  const agent = { version: "1.0.1", commit: "a".repeat(40) },
    panel = { version: "1.0.2", commit: "b".repeat(40) };
  const put = (path, data) =>
    writeFileSync(
      join(dir, path),
      typeof data === "string" ? data : JSON.stringify(data),
    );
  mkdirSync(join(dir, "assets/downloads/agent"), { recursive: true });
  mkdirSync(join(dir, "assets/install"));
  const sql = "SELECT 1;";
  put("assets/install/palsproxy.sql", sql);
  const sha = {},
    digests = {};
  for (const arch of ["amd64", "arm64"]) {
    const name = "palsproxy-agent-linux-" + arch + ".tar.gz";
    digests[arch] = sha256(name);
    const folder = "assets/downloads/agent/sha256/" + digests[arch];
    mkdirSync(join(dir, folder), { recursive: true });
    put(folder + "/" + name, name);
  }
  for (const name of agentFiles) {
    const value =
      name === "release.json"
        ? JSON.stringify({ ...agent, channel: "stable", sha256: digests })
        : name;
    sha[name] = sha256(value);
    put("assets/downloads/agent/" + name, value);
  }
  const lock = {
    schema: 1,
    panel,
    agent,
    from: { agent, panel: { version: "1.0.1", commit: "c".repeat(40) } },
    sha256: sha,
  };
  const record = {
    ...describeDeployment({
      commit: "d".repeat(40),
      bytes: Buffer.from(JSON.stringify(lock)),
    }),
    browser_install_sha256: sha256(sql),
  };
  const release = {
    ...panel,
    channel: "stable",
    dirty: false,
    agent_version: agent.version,
    agent_commit: agent.commit,
    deployment_commit: record.deployment_commit,
    deployment_sha256: record.deployment_sha256,
  };
  const template = workerTemplate(
    JSON.parse(readFileSync("wrangler.jsonc", "utf8")),
    agent.version,
  );
  put("pp.lock.json", lock);
  put("assets/release.json", release);
  put("wrangler.template.jsonc", template);
  const manifest = {
    format: 1,
    wrangler: "1.2.3",
    release,
    files: inventory(dir),
  };
  put("manifest.json", manifest);
  const site = { record, dir, lock, template, manifest, recheck() {} };
  const calls = {
    write: 0,
    upload: 0,
    revoke: 0,
    version: "live",
    ref,
    empty: true,
  };
  const request = async (input, init = {}) => {
    const { hostname, pathname: path } = new URL(input);
    const cf = hostname === "dash.cloudflare.com";
    if (path.endsWith("/token")) {
      return Response.json({
        access_token: "example-access",
        refresh_token: cf ? undefined : "example-refresh",
        token_type: "Bearer",
        expires_in: 3600,
        scope: cf
          ? install
            ? "workers-example.write"
            : "workers-example.read"
          : "projects:read" + (install ? " database:write" : ""),
        project_refs: [ref],
      });
    }
    if (path.endsWith("/revoke")) {
      calls.revoke++;
      return new Response(null, { status: cf ? 200 : 204 });
    }
    if (path === "/v1/projects/" + ref)
      return Response.json({ id: calls.ref, status: "ACTIVE_HEALTHY" });
    if (path.endsWith("/database/query")) {
      const body = JSON.parse(init.body);
      if (body.read_only) return Response.json([{ empty: calls.empty }]);
      if (body.query !== sql) throw Error();
      calls.write++;
      return Response.json([]);
    }
    if (path === "/auth/v1/settings") return Response.json({});
    if (path.endsWith("/palsproxy_identity_v1"))
      return Response.json({ revision: 1 });
    const success = (result) => Response.json({ success: true, result });
    if (path.endsWith("/subdomain")) return success({ subdomain: "example" });
    if (path.endsWith("/settings")) {
      if (install)
        return Response.json({ errors: [{ code: 10007 }] }, { status: 404 });
      const vars = {
        ...template.vars,
        APP_ORIGIN: form.origin,
        SUPABASE_URL: "https://" + ref + ".supabase.co",
      };
      return success({
        bindings: [
          ...Object.entries(vars).map(([name, text]) => ({
            name,
            text,
            type: "plain_text",
          })),
          ...["DATA_ENCRYPTION_KEY", "SUPABASE_SECRET_KEY"].map((name) => ({
            type: "secret_text",
            name,
          })),
        ],
      });
    }
    if (path.endsWith("/deployments"))
      return success({
        deployments: [
          {
            created_on: new Date(0).toISOString(),
            versions: [{ percentage: 100, version_id: calls.version }],
          },
        ],
      });
    if (path === "/api/v1/system/status")
      return Response.json({ initialized: !install });
    if (path === "/api/v1/capabilities")
      return Response.json({
        release: panel.version,
        bundled_agent_version: agent.version,
      });
    if (path === "/release.json") return Response.json(release);
    if (path === "/downloads/agent/release.json")
      return Response.json({ ...agent, channel: "stable" });
    throw Error("Unexpected request");
  };
  function run(_, args) {
    if (args[0] === "--version") return manifest.wrangler;
    if (!args.includes("--dry-run")) calls.upload++;
  }
  return {
    options: {
      site,
      tmp,
      env,
      home,
      request,
      port: 0,
      inspectSite,
      runSite: (opts) => runSite({ ...opts, run }),
    },
    calls,
    cleanup: () => rmSync(tmp, { force: true, recursive: true }),
  };
}
