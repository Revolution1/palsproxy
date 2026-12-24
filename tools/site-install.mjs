import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "./release.mts";
import { buildPanel } from "./build-with-agent.mjs";
import { deploy } from "./deploy.mjs";
import {
  productionLock,
  lockedTarget,
  workersBuildCommit,
} from "./deployment.mjs";
import {
  verifySnapshot,
  selectDeployment,
  upstreamRecommendations,
} from "./recommendations.mjs";

export function checkInstall(data, commit, bytes, sql) {
  const record = selectDeployment(data, "recommended");
  if (record.deployment_commit !== commit || !record.browser_install_sha256)
    throw Error("No reviewed browser installation for this deployment");
  verifySnapshot(record, bytes);
  if (
    sql !== undefined &&
    createHash("sha256").update(sql).digest("hex") !==
      record.browser_install_sha256
  )
    throw Error("SQL differs from the reviewed panel");
}

async function install() {
  const [commit, ...rest] = process.argv.slice(2);
  const { WORKERS_CI_BRANCH, INSTANCE_BRANCH = "main" } = process.env;
  if (
    rest.length ||
    !commit?.match(/^[a-f0-9]{40}$/) ||
    WORKERS_CI_BRANCH !== INSTANCE_BRANCH ||
    INSTANCE_BRANCH === "production"
  )
    throw Error("Expected a dedicated site branch");
  const checkout = workersBuildCommit(process.env, git("rev-parse", "HEAD"));
  const { bytes } = productionLock(commit);
  function verify(sql) {
    if (
      checkout !== git("rev-parse", "HEAD") ||
      git("status", "--porcelain", "--untracked-files=normal")
    )
      throw Error("Unexpected template");
    checkInstall(upstreamRecommendations(), commit, bytes, sql);
  }
  verify();
  const target = lockedTarget(bytes, true);
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) =>
      /^(PATH|HOME|TMPDIR|LANG|CI|PNPM_HOME|COREPACK_HOME)$/.test(k),
    ),
  );
  await buildPanel(target, env);
  await deploy(
    {},
    {
      target,
      install: true,
      verify: () =>
        verify(
          readFileSync(
            join(target.base, "apps/web/dist/install/palsproxy.sql"),
          ),
        ),
    },
  );
  console.log(
    "Open /install/site on the new Worker to check the database and bind the owner.",
  );
}
if (import.meta.main)
  install().catch(() => {
    console.error(
      "First installation stopped. Check the recommended version, SQL digest, connected branch and availability of the new Worker. Never overwrite an existing site.",
    );
    process.exitCode = 1;
  });
