import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { git, root, verifyBuild } from "./release.mts";
import { buildPanel } from "./build-with-agent.mjs";
import { deploy } from "./deploy.mjs";
import {
  productionLock,
  lockedTarget,
  workersBuildCommit,
} from "./deployment.mjs";
import {
  approvedRecord,
  checkFollow,
  upstreamRecommendations,
} from "./recommendations.mjs";
import { checkDeploymentTarget, servingVersion } from "./worker-settings.mjs";
import { prepareDatabase } from "./site-database.mjs";
import { samePair } from "../packages/contracts/src/recommendations.ts";
import {
  buildEventSchema,
  upgradeFailureSchema,
  upgradeReceiptSchema,
} from "../packages/contracts/src/site-upgrade.ts";

export function failureReason(error, step) {
  const known = upgradeFailureSchema.safeParse(error?.upgradeReason);
  if (known.success) return known.data;
  if (step === "backup") return "backup";
  if (["migrating", "rpc", "checking"].includes(step)) return "database";
  if (["switching", "verifying"].includes(step)) return "cutover";
  return "build";
}

export function review(data, { source, target }, bytes, automatic = false) {
  const record = approvedRecord(data, target.deployment_sha256);
  if (
    !data.recommended ||
    (automatic &&
      (data.recommended !== record.deployment_commit ||
        !record.automatic_patch_from?.some((v) => samePair(v, source)))) ||
    record.deployment_commit !== target.deployment_commit ||
    !samePair(record, target) ||
    !record.site_upgrade_from?.some((v) => samePair(v, source)) ||
    !data.deployments.some(
      (d) =>
        d.deployment_sha256 === source.deployment_sha256 && samePair(d, source),
    )
  )
    throw Object.assign(Error("Unverified site upgrade"), {
      upgradeReason: "release",
    });
  return checkFollow(record, bytes, source);
}

export async function serving(env, plan, request = fetch) {
  const worker = await servingVersion(env, request);
  const origin = env.INSTANCE_ORIGIN;
  const live = await checkDeploymentTarget(
    origin,
    { ...plan.target, from: plan.source },
    request,
  );
  const side = samePair(live, plan.source) ? "source" : "target";
  if (
    !worker ||
    live.panel.deployment_sha256 !== plan[side].deployment_sha256 ||
    live.panel.deployment_commit !== plan.source.tool_commit ||
    (worker === plan.source.worker_version) !== (side === "source")
  )
    throw Error("Unexpected Worker");
  const status = await request(new URL("/api/v1/system/status", origin), {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!status.ok || (await status.json()).initialized !== true)
    throw Error("Site not ready");
  return { side, worker };
}

async function main() {
  process.umask(0o077);
  const env = process.env;
  const {
    INSTANCE_ORIGIN: origin,
    INSTANCE_BRANCH: branch,
    WORKERS_CI_BUILD_UUID: build,
    SITE_RECONCILE_ID: reconcile,
  } = env;
  if (
    !branch ||
    branch === "production" ||
    branch !== env.WORKERS_CI_BRANCH ||
    !env.INSTANCE_NAME ||
    !env.INSTANCE_SUPABASE_URL ||
    !origin?.startsWith("https://") ||
    new URL(origin).origin !== origin ||
    !env.SITE_UPGRADE_TOKEN?.match(/^[a-f0-9]{64}$/)
  )
    throw Error("Missing site binding");
  const tool_commit = workersBuildCommit(env, git("rev-parse", "HEAD"));
  const secrets = {};
  for (const name of Object.keys(env))
    if (name.startsWith("SITE_")) {
      secrets[name] = env[name];
      delete env[name];
    }
  function clean() {
    if (
      tool_commit !== git("rev-parse", "HEAD") ||
      git("status", "--porcelain", "--untracked-files=normal")
    )
      throw Error("Unexpected deployment checkout");
  }
  clean();
  let receipt;
  async function report(action, backup_sha256, worker, reason) {
    const event = buildEventSchema.parse({
      build,
      tool_commit,
      action,
      reason,
      id: receipt?.id ?? reconcile,
      backup_sha256,
    });
    const response = await fetch(origin + "/api/internal/site-upgrade", {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + secrets.SITE_UPGRADE_TOKEN,
      },
      body: JSON.stringify({ ...event, worker_version: worker }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok)
      throw Object.assign(Error("Missing approval"), {
        upgradeReason: "approval",
      });
    const data = await response.json();
    const next = upgradeReceiptSchema.parse(data.receipt);
    if (
      next.plan.source.tool_commit !== tool_commit ||
      (receipt &&
        (!isDeepStrictEqual(receipt.plan, next.plan) ||
          receipt.id !== next.id)) ||
      (worker && worker !== data.worker_version)
    )
      throw Error("Approval mismatch");
    receipt = next;
    console.log("Site upgrade · " + action);
  }
  await report(reconcile ? "inspect" : "claim");
  const { plan } = receipt;
  async function prove(side) {
    const live = await serving(env, plan);
    if (live.side !== side) throw Error("Unexpected serving version");
    return live.worker;
  }
  if (reconcile) {
    const { side, worker } = await serving(env, plan);
    await report(side === "target" ? "succeeded" : "failed", undefined, worker);
    return;
  }
  let switching = false;
  let preparingDatabase = false;
  try {
    await prove("source");
    const snapshot = productionLock(plan.target.deployment_commit);
    function verify() {
      clean();
      review(
        upstreamRecommendations(),
        plan,
        snapshot.bytes,
        receipt.automatic,
      );
    }
    verify();
    const target = lockedTarget(snapshot.bytes, true);
    const buildEnv = Object.fromEntries(
      Object.entries(env).filter(([k]) =>
        /^(PATH|HOME|TMPDIR|LANG|CI|PNPM_HOME|COREPACK_HOME|NODE_OPTIONS)$/.test(
          k,
        ),
      ),
    );
    await buildPanel(target, buildEnv);
    // A panel that cannot read the persistent receipt would strand its owner.
    const spec = JSON.parse(
      readFileSync(
        join(
          target.base,
          "apps/web/dist/api/_openapi",
          target.info.version,
          "postgres.json",
        ),
        "utf8",
      ),
    );
    const route = spec.paths["/api/v1/admin/site-upgrade"];
    if (
      (receipt.automatic &&
        spec.paths["/api/v1/admin/site-upgrade/patches"]?.put?.operationId !==
          "setAutomaticPatches") ||
      route?.get?.operationId !== "getSiteUpgrade" ||
      route?.post?.operationId !== "startSiteUpgrade"
    )
      throw Error("Target lacks site upgrade support");
    await deploy(
      {},
      {
        target,
        verify,
        async beforeDeploy() {
          // deploy() runs in the pinned panel checkout. Revalidate after its dry run.
          async function guard() {
            verify();
            verifyBuild(target);
            await prove("source");
          }
          await guard();
          if (plan.source.panel.commit !== plan.target.panel.commit) {
            preparingDatabase = true;
            await prepareDatabase({
              base: target.base,
              origin: env.INSTANCE_SUPABASE_URL,
              secrets,
              receipt,
              report: async (action, sha) => {
                if (action === "migrating" || action === "rpc") await guard();
                await report(action, sha);
              },
              store: (op, object, path) =>
                execFileSync(
                  "wrangler",
                  ["r2", "object", op, object, "--remote", "--file", path],
                  { cwd: root, stdio: "pipe", timeout: 120000 },
                ),
            });
            preparingDatabase = false;
          } else await report("checking");
          await guard();
          await report("switching", undefined, plan.source.worker_version);
          switching = true;
        },
      },
    );
    await report("verifying");
    for (let attempt = 0; attempt < 6; attempt++) {
      let worker;
      try {
        worker = await prove("target");
      } catch {
        await sleep(5000);
        continue;
      }
      await report("succeeded", undefined, worker);
      return;
    }
    throw Error("Unconfirmed cutover");
  } catch (error) {
    const reason = failureReason(
      error,
      preparingDatabase && receipt.step === "preparing"
        ? "checking"
        : receipt.step,
    );
    console.error("Site upgrade stopped · " + reason);
    if (!switching) {
      try {
        await report("failed", undefined, await prove("source"), reason);
      } catch {
        await report("unknown", undefined, undefined, reason);
      }
    } else await report("unknown", undefined, undefined, reason);
    throw Error("Upgrade stopped");
  }
}

if (import.meta.main)
  main().catch(() => {
    console.error(
      "No further deployment authorized. Check the site receipt and Workers Builds.",
    );
    process.exitCode = 1;
  });
