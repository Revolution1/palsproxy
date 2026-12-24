import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { git } from "./release.mts";
import { checkReleases, parseLock, productionLock } from "./deployment.mjs";
import { samePair } from "../packages/contracts/src/recommendations.ts";
import {
  file,
  describeDeployment,
  readRecommendations,
  selectDeployment,
  upstreamRecommendations,
  verifyHistory,
  verifySnapshot,
} from "./recommendations.mjs";

const {
  values: {
    accepted,
    withdraw,
    latest,
    verify,
    publish,
    zh,
    en,
    "verified-from": direct,
    "site-upgrade-from": rehearsed,
    "automatic-patch-from": patches,
    "browser-install-sha256": browserSQL,
  },
} = parseArgs({
  options: {
    accepted: { type: "string" },
    withdraw: { type: "string" },
    latest: { type: "string" },
    verify: { type: "boolean" },
    publish: { type: "boolean" },
    zh: { type: "string" },
    en: { type: "string" },
    "automatic-patch-from": { type: "string", multiple: true },
    "browser-install-sha256": { type: "string" },
    "site-upgrade-from": { type: "string", multiple: true },
    "verified-from": { type: "string", multiple: true },
  },
});
if (
  [accepted, withdraw, latest, verify].filter(Boolean).length !== 1 ||
  (publish && !latest) ||
  ((direct || rehearsed || patches || browserSQL !== undefined) && !accepted) ||
  (browserSQL !== undefined && !/^[a-f0-9]{64}$/.test(browserSQL)) ||
  ((zh || en) && !withdraw) ||
  (withdraw && (!zh || !en)) ||
  [
    accepted,
    withdraw,
    latest,
    ...(direct ?? []),
    ...(rehearsed ?? []),
    ...(patches ?? []),
  ].some((v) => v !== undefined && !/^[0-9a-f]{40}$/.test(v))
)
  throw Error(
    "Select --verify, --accepted <production SHA> [--verified-from <SHA>] [--site-upgrade-from <SHA>] [--automatic-patch-from <SHA>] [--browser-install-sha256 <digest>], --withdraw <SHA> --zh <reason> --en <reason>, or --latest <SHA> [--publish]",
  );

if (verify) {
  verifyHistory(readRecommendations(), "origin/production");
  console.log("Recommendation history verified");
} else if (latest) {
  const data = upstreamRecommendations(),
    record = selectDeployment(data, "recommended");
  if (record.deployment_commit !== latest)
    throw Error("Upstream recommendation changed");
  const snapshot = productionLock("production");
  if (snapshot.commit !== latest)
    throw Error("Verify current production before updating Latest");
  const lock = verifySnapshot(record, snapshot.bytes);
  await checkReleases(lock);
  const tag = "v" + lock.panel.version;
  console.log(
    publish ? "Updating GitHub Latest" : "Preview GitHub Latest",
    tag,
    latest,
  );
  if (publish)
    execFileSync(
      "gh",
      ["release", "edit", tag, "--repo", "Revolution1/palsproxy", "--latest"],
      { stdio: "inherit" },
    );
} else {
  if (git("status", "--porcelain", "--", file))
    throw Error("Review local recommendation changes first");
  const data = readRecommendations();
  if (withdraw) {
    const record = selectDeployment(data, withdraw);
    delete record.site_upgrade_from;
    delete record.automatic_patch_from;
    delete record.browser_install_sha256;
    record.withdrawn = { "zh-CN": zh, en };
    if (data.recommended === withdraw) data.recommended = null;
  } else {
    const snapshot = productionLock("production");
    if (snapshot.commit !== accepted)
      throw Error("Expected the accepted production HEAD");
    const target = describeDeployment(snapshot);
    const lock = parseLock(snapshot.bytes);
    await checkReleases(lock);
    const existing = data.deployments.find(
      (d) => d.deployment_commit === accepted,
    );
    if (existing?.withdrawn)
      throw Error("Do not restore a withdrawn deployment");
    const record = existing ?? target;
    if (!existing) data.deployments.unshift(record);
    for (const commit of direct ?? []) {
      const source = parseLock(productionLock(commit).bytes);
      if (!record.verified_from.some((p) => samePair(p, source)))
        record.verified_from.push({ panel: source.panel, agent: source.agent });
    }
    for (const commit of rehearsed ?? []) {
      const start = data.deployments.find(
        (d) => d.deployment_commit === commit,
      );
      if (
        !start ||
        ![record.from, ...record.verified_from].some((p) => samePair(p, start))
      )
        throw Error("Rehearsal must reference a known, reviewed upgrade path");
      record.site_upgrade_from ??= [];
      if (!record.site_upgrade_from.some((p) => samePair(p, start)))
        record.site_upgrade_from.push({
          panel: start.panel,
          agent: start.agent,
        });
    }
    if (browserSQL) record.browser_install_sha256 = browserSQL;
    for (const commit of patches ?? []) {
      const start = data.deployments.find(
        (d) => d.deployment_commit === commit,
      );
      if (!start || !record.site_upgrade_from?.some((p) => samePair(p, start)))
        throw Error("Enable only rehearsed site upgrades");
      record.automatic_patch_from ??= [];
      if (!record.automatic_patch_from.some((p) => samePair(p, start)))
        record.automatic_patch_from.push({
          panel: start.panel,
          agent: start.agent,
        });
    }
    data.recommended = accepted;
    verifyHistory(data, accepted);
  }
  const text = JSON.stringify(data, null, 2) + "\n";
  readRecommendations(text);
  writeFileSync(file, text);
  console.log(
    "Review " +
      file +
      " in a separate PR. No publication or deployment performed.",
  );
}
