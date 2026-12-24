import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { sha256 } from "./site-package-verify.mjs";
import { validateInstance } from "./worker-settings.mjs";

const key = () => randomBytes(32).toString("hex");
const probe =
  "SELECT to_regnamespace('palsproxy') IS NULL AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='palsproxy_identity_v1') AS empty";

export function approvedSQL(site) {
  if (site.template.workers_dev !== true || !site.record.browser_install_sha256)
    throw Error();
  const bytes = readFileSync(join(site.dir, "assets/install/palsproxy.sql"));
  if (sha256(bytes) !== site.record.browser_install_sha256) throw Error();
  return bytes.toString();
}

export async function prepareBinding(
  { site, home, tmp, request, inspectSite, runSite },
  grants,
  install,
  form,
  stage,
) {
  const ref = grants.get("supabase").project_refs[0];
  const { account, worker, origin } = form;
  const settings = {
    CLOUDFLARE_ACCOUNT_ID: account,
    INSTANCE_NAME: worker,
    INSTANCE_ORIGIN: origin,
    INSTANCE_SUPABASE_URL: "https://" + ref + ".supabase.co",
  };
  validateInstance(settings);
  if (
    typeof account !== "string" ||
    !/^[a-f0-9]{32}$/.test(account) ||
    !/^https:\/\/[a-z0-9.-]+$/.test(origin)
  )
    throw Error();
  const cf = () => grants.get("cloudflare").access_token;
  async function json(url, token, query) {
    const response = await request(url, {
      method: query ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(query ? 90000 : 15000),
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: query
        ? JSON.stringify({ query, read_only: query === probe })
        : undefined,
    });
    if (!response.ok) throw Error();
    return response.json();
  }
  const projectURL = "https://api.supabase.com/v1/projects/" + ref;
  const supa = (query) =>
    json(
      projectURL + (query ? "/database/query" : ""),
      grants.get("supabase").access_token,
      query,
    );
  async function verifyTargets() {
    stage("project");
    const project = await supa();
    if (
      (project.ref ?? project.id) !== ref ||
      project.status !== "ACTIVE_HEALTHY"
    )
      throw Error();
    if (!install) return;
    stage("domain");
    const sub = await json(
      "https://api.cloudflare.com/client/v4/accounts/" +
        account +
        "/workers/subdomain",
      cf(),
    );
    if (
      !sub.success ||
      !sub.result?.subdomain ||
      !/^[a-z0-9-]+$/.test(sub.result.subdomain) ||
      origin !==
        "https://" + worker + "." + sub.result.subdomain + ".workers.dev"
    )
      throw Error();
  }
  const save = (directory, secrets) => {
    mkdirSync(directory, { mode: 0o700 });
    const write = (name, obj) =>
      writeFileSync(
        join(directory, name),
        JSON.stringify(obj, null, 2) + "\n",
        { flag: "wx", mode: 0o600 },
      );
    write("instance.json", settings);
    if (secrets) write("install.json", secrets);
  };
  const summary = { account, worker, origin, ref };
  if (!install) {
    async function check() {
      await verifyTargets();
      stage("site");
      site.recheck();
      return inspectSite(site, settings, cf(), false, request);
    }
    const current = await check();
    return {
      summary: {
        ...summary,
        panel: current.live.panel.version,
        agent: current.live.agent.version,
      },
      async apply() {
        if (!isDeepStrictEqual(current, await check())) throw Error();
        stage("save");
        save(home);
      },
    };
  }

  const secrets = {
    SUPABASE_SECRET_KEY: form.secret,
    DATA_ENCRYPTION_KEY: key(),
    SETUP_SECRET: key(),
    GITHUB_CLIENT_ID: form.github,
    GITHUB_CLIENT_SECRET: form.githubSecret,
  };
  settings.INSTANCE_AUTH = "github";
  const sql = approvedSQL(site);
  async function checkEmpty() {
    await verifyTargets();
    stage("database");
    if ((await supa(probe))?.[0]?.empty !== true) throw Error();
    const check = await request(
      settings.INSTANCE_SUPABASE_URL + "/auth/v1/settings",
      {
        headers: { apikey: secrets.SUPABASE_SECRET_KEY },
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!check.ok) throw Error();
  }
  async function run(apply) {
    stage("site");
    await runSite({
      site,
      tmp,
      home,
      install: true,
      token: cf(),
      request,
      apply: apply ? site.record.deployment_commit : undefined,
      progress: () => {},
      webInstall: { settings, secrets },
      async database({ recheck }) {
        await checkEmpty();
        if (!apply) return;
        stage("site");
        await recheck();
        stage("save");
        save(home, secrets);
        stage("initialize");
        await supa(sql);
        stage("publish");
      },
      async beforeDeploy() {
        await verifyTargets();
        stage("publish");
      },
    });
  }
  await run(false);
  return {
    summary: {
      ...summary,
      panel: site.record.panel.version,
      agent: site.record.agent.version,
      commit: site.record.deployment_commit,
    },
    apply: () => run(true),
  };
}
