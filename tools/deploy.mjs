import { verifyBuild } from "./release.mts";
import { approvedRecord, upstreamRecommendations } from "./recommendations.mjs";
import { checkCommitted, checkReleases, checkTags } from "./deployment.mjs";
import {
  buildTarget,
  personalBuild,
  followsRelease,
  verifyTrial,
} from "./site-trial.mjs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { experimental_readRawConfig } from "wrangler";

import {
  applySite,
  checkDeploymentTarget,
  configureProject,
  inheritWorker,
  configureLogin,
  configureOrigin,
  validateInstallSecrets,
  validateInstance,
} from "./worker-settings.mjs";
import { parseArgs } from "node:util";
if (import.meta.main) {
  const { values: args } = parseArgs({
    options: {
      instance: { type: "string" },
      "install-secrets": { type: "string" },
      "dry-run": { type: "boolean" },
      locked: { type: "boolean" },
      apply: { type: "boolean" },
    },
  });
  await deploy(args);
}

export async function deploy(args, upgrade) {
  function readJson(path) {
    try {
      return JSON.parse(readFileSync(path, "utf8"));
    } catch {
      throw new Error(
        "Cannot read deployment JSON. Check path and JSON syntax.",
      );
    }
  }
  const { WORKERS_CI_BRANCH, INSTANCE_BRANCH = "main" } = process.env;
  const local = args.instance !== undefined;
  const secrets =
    args["install-secrets"] === undefined
      ? undefined
      : resolve(args["install-secrets"]);
  if (
    (local && WORKERS_CI_BRANCH !== undefined) ||
    (args.apply && (!local || args["dry-run"])) ||
    (secrets !== undefined && (!local || !secrets.endsWith(".json")))
  )
    throw new Error(
      "Local deployment uses --instance FILE [--apply] [--install-secrets FILE.json] outside Workers Builds",
    );
  const dry = local ? !args.apply : args["dry-run"];
  if (
    !local &&
    !dry &&
    (!WORKERS_CI_BRANCH || WORKERS_CI_BRANCH !== INSTANCE_BRANCH)
  )
    throw new Error(
      "Remote deployment requires the configured Workers Builds production branch",
    );
  const settings = local ? readJson(args.instance) : process.env;
  const { INSTANCE_NAME } = settings;
  const target = upgrade?.target ?? (await buildTarget(args.locked, dry));
  if (target?.trial && (local || upgrade))
    throw Error("Trials require upstream Workers Builds");
  const release = verifyBuild(target);
  const siteRecord =
    target?.custom && (local || !dry)
      ? approvedRecord(upstreamRecommendations(), release.deployment_sha256)
      : undefined;
  const agentOnly =
    target &&
    target.lock.from.panel.version === release.version &&
    !(siteRecord && (secrets || upgrade?.install));
  function readConfig() {
    return experimental_readRawConfig({ config: "wrangler.jsonc" }).rawConfig;
  }
  const site = readConfig();
  let config = site;
  if (target) {
    if (secrets && agentOnly)
      throw Error("Agent rollout cannot install a site");
    checkTags(target.lock);
    if (!dry) {
      if (upgrade) upgrade.verify();
      else checkCommitted(target);
      await checkReleases(target.lock);
    }
    process.chdir(target.base);
    config = readConfig();
    applySite(config, site);
  }
  if (local) {
    validateInstance(settings);
    if (
      !/^[a-f0-9]{32}$/i.test(settings.CLOUDFLARE_ACCOUNT_ID) ||
      (process.env.CLOUDFLARE_ACCOUNT_ID &&
        process.env.CLOUDFLARE_ACCOUNT_ID !== settings.CLOUDFLARE_ACCOUNT_ID)
    )
      throw new Error("Missing or conflicting Cloudflare account ID");
    config.account_id = settings.CLOUDFLARE_ACCOUNT_ID;
  }
  function localCredentials() {
    let token = process.env.CLOUDFLARE_API_TOKEN;
    if (!token) {
      const result = spawnSync("wrangler", ["auth", "token", "--json"], {
        encoding: "utf8",
        stdio: "pipe",
      });
      try {
        if (result.status === 0) token = JSON.parse(result.stdout).token;
      } catch {
        // Never print auth command output.
      }
    }
    if (!token)
      throw Error(
        "Run pnpm exec wrangler login or set CLOUDFLARE_API_TOKEN to check the target Worker",
      );
    return { ...settings, CLOUDFLARE_API_TOKEN: token };
  }

  const personal =
    !!target && !local && !upgrade && !target.custom && personalBuild();
  // Request the persistent bootstrap binding when inheriting the connected Worker.
  if (personal) config.vars.PP_UPSTREAM_CHANNEL = "";
  let activeRevision;
  if (local && secrets && dry) {
    config.name = INSTANCE_NAME;
    configureProject(config, settings);
  } else if (local) {
    activeRevision = await inheritWorker(
      config,
      localCredentials(),
      fetch,
      secrets ? "install" : "upgrade",
    );
  } else if (upgrade?.install) {
    if (
      site.vars.SUPABASE_URL ===
        "https://replace-project-reference.supabase.co" ||
      !site.name ||
      !site.vars.APP_ORIGIN
    )
      throw Error("Use the dedicated site template with a new Worker");
    await inheritWorker(
      config,
      {
        ...settings,
        INSTANCE_NAME: site.name,
        INSTANCE_ORIGIN: site.vars.APP_ORIGIN,
        INSTANCE_SUPABASE_URL: site.vars.SUPABASE_URL,
      },
      fetch,
      "install",
    );
  } else if (WORKERS_CI_BRANCH) {
    const button =
      config.vars.SUPABASE_URL !==
      "https://replace-project-reference.supabase.co";
    if (button) {
      activeRevision = await inheritWorker(
        config,
        {
          ...settings,
          INSTANCE_NAME: INSTANCE_NAME ?? config.name,
          INSTANCE_ORIGIN: settings.INSTANCE_ORIGIN ?? config.vars.APP_ORIGIN,
          INSTANCE_SUPABASE_URL:
            settings.INSTANCE_SUPABASE_URL ?? config.vars.SUPABASE_URL,
        },
        fetch,
        "button",
      );
    } else {
      activeRevision = await inheritWorker(config, settings);
    }
  } else {
    // Only the no-instance offline package check reaches this branch.
    configureProject(config, {
      INSTANCE_ORIGIN: "https://palsproxy.example.org",
      INSTANCE_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
    });
  }
  const previous = { ...config.vars };
  configureLogin(config.vars, settings, activeRevision !== undefined);
  if (secrets) {
    if (process.platform !== "win32" && statSync(secrets).mode & 0o077)
      throw new Error("Install secrets must be private (chmod 600)");
    const data = readJson(secrets);
    validateInstallSecrets(config.vars, data);
  }
  const scripts = settings.INSTANCE_SCRIPT_EXECUTION_ENABLED;
  if (scripts !== undefined) {
    if (scripts !== "true" && scripts !== "false")
      throw new Error(
        "INSTANCE_SCRIPT_EXECUTION_ENABLED must be true or false",
      );
    config.vars.SCRIPT_EXECUTION_ENABLED = scripts;
  }
  if (
    settings.WRANGLER_CI_OVERRIDE_NAME &&
    settings.WRANGLER_CI_OVERRIDE_NAME !== config.name
  )
    throw new Error("Worker name differs from the connected Worker");

  const origin = configureOrigin(config);
  // Use this deployment's verified assets, never a binding from a prior release.
  config.vars.BUNDLED_AGENT_VERSION = release.agent_version ?? "";
  for (const name of ["AGENT_NOTIFICATIONS_ENABLED", "AGENT_ROLLOUT_ENABLED"]) {
    const value = settings["INSTANCE_" + name] ?? config.vars[name] ?? "true";
    if (value !== "true" && value !== "false")
      throw new Error("Invalid " + name);
    config.vars[name] = value;
  }
  if (agentOnly && (local || WORKERS_CI_BRANCH)) {
    if (
      activeRevision === undefined ||
      config.vars.AGENT_ROLLOUT_ENABLED !== "true" ||
      Object.keys(config.vars).some(
        (name) =>
          name !== "BUNDLED_AGENT_VERSION" &&
          config.vars[name] !== previous[name],
      )
    )
      throw Error(
        "Agent rollout needs an existing site with automatic updates enabled and unchanged settings",
      );
  }
  if (personal && target.trial && !activeRevision)
    throw Error("Trial requires an existing connected site");
  const priorChannel = previous.PP_UPSTREAM_CHANNEL;
  if (personal)
    config.vars.PP_UPSTREAM_CHANNEL =
      priorChannel ||
      (settings.PP_TRIAL_ENABLED === "true" ? "preview" : "stable");
  async function permitted() {
    if (!personal || !activeRevision || agentOnly) return true;
    if (
      await followsRelease(
        origin,
        release,
        priorChannel,
        settings.PP_TRIAL_ENABLED,
      )
    )
      return true;
    console.log(
      "Site release policy: skipping v" +
        release.version +
        "; keeping the serving version",
    );
    return false;
  }
  if (!dry && !(await permitted())) return;
  const checkLive = () =>
    checkDeploymentTarget(
      origin,
      target.lock,
      fetch,
      siteRecord,
      personal ? target.info : undefined,
    );
  if (target && activeRevision !== undefined) await checkLive();
  const changed = Object.keys(config.vars).filter(
    (key) => previous[key] !== config.vars[key],
  );
  if (!upgrade)
    console.log(
      JSON.stringify({
        target: config.name,
        account: config.account_id ?? settings.CLOUDFLARE_ACCOUNT_ID,
        origin: origin.origin,
        loginRevision: config.vars.AUTH_CONFIG_REVISION,
        changed,
        keepOtherVars: !!config.keep_vars,
        deploymentCommit: release.deployment_commit,
        manifestSha256: release.deployment_sha256,
        panel: release.version,
        agent: release.agent_version,
        agentCommit: release.agent_commit,
        rollout: config.vars.AGENT_ROLLOUT_ENABLED,
        dryRun: !!dry,
        existingLoginRevision: activeRevision,
        checkedRemote: !!WORKERS_CI_BRANCH || (local && !(secrets && dry)),
      }),
    );
  const message = [
    ...(target ? ["Git", release.deployment_commit] : []),
    release.channel,
    "v" + release.version,
    release.commit,
    ...(release.agent_commit
      ? ["Agent", "v" + release.agent_version, release.agent_commit]
      : []),
    release.dirty ? "(dirty)" : "",
  ]
    .join(" ")
    .trim();
  const path = `.instance-${randomUUID()}.jsonc`;
  function run(...command) {
    const result = spawnSync("wrangler", [...command, "--config", path], {
      stdio: upgrade ? "pipe" : "inherit",
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`Wrangler ${command[0]} failed`);
  }
  writeFileSync(path, JSON.stringify(config), { mode: 0o600, flag: "wx" });
  try {
    run("deploy", "--dry-run");
    if (!dry) {
      if (target?.trial) {
        await verifyTrial(target, false);
        verifyBuild(target);
        await checkLive();
      } else if (upgrade?.install) {
        upgrade.verify();
        await inheritWorker(
          config,
          {
            ...settings,
            INSTANCE_NAME: site.name,
            INSTANCE_ORIGIN: site.vars.APP_ORIGIN,
            INSTANCE_SUPABASE_URL: site.vars.SUPABASE_URL,
          },
          fetch,
          "install",
        );
      } else if (upgrade) {
        if (
          !activeRevision ||
          changed.some((k) => k !== "BUNDLED_AGENT_VERSION") ||
          config.name !== settings.INSTANCE_NAME ||
          origin.origin !== settings.INSTANCE_ORIGIN ||
          config.vars.SUPABASE_URL !== settings.INSTANCE_SUPABASE_URL ||
          config.vars.SUPABASE_IDENTITY_FUNCTION !== "palsproxy_identity_v1"
        )
          throw Error("Upgrade must preserve the connected site");
        await upgrade.beforeDeploy();
      }
      if (personal && !target.trial) await checkLive();
      if (!(await permitted())) return;
      run(
        "deploy",
        "--message",
        message,
        ...(secrets ? ["--secrets-file", secrets] : []),
      );
    }
  } finally {
    unlinkSync(path);
  }
}
