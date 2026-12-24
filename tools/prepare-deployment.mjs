import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  checkFollow,
  selectDeployment,
  upstreamRecommendations,
} from "./recommendations.mjs";
import { git } from "./release.mts";
import {
  component,
  lockPath,
  parseLock,
  published,
  productionLock,
  checkReleases,
  releaseHashes,
  sitePath,
} from "./deployment.mjs";

const {
  values: { panel, agent, from, follow, check },
} = parseArgs({
  options: {
    panel: { type: "string" },
    agent: { type: "string" },
    from: { type: "string" },
    follow: { type: "string" },
    check: { type: "boolean" },
  },
});
if (
  [panel, agent, follow].filter(Boolean).length !== 1 ||
  (from && !agent) ||
  (check && !follow)
)
  throw Error(
    "Select --panel vX.Y.Z, --agent agent-vX.Y.Z or --follow recommended|<full commit> [--check]",
  );
const path = follow ? sitePath : lockPath;
const previous = existsSync(path) ? parseLock(readFileSync(path)) : undefined;
if (previous && git("status", "--porcelain", "--", path))
  throw Error("Keep or restore local deployment changes before updating");
if (!follow && existsSync(sitePath))
  throw Error("Use --follow in a self-hosted repository");
if (from && previous) throw Error("--from is only for the first deployment");
let bytes;
if (follow) {
  const record = selectDeployment(upstreamRecommendations(), follow);
  const snapshot = productionLock(record.deployment_commit);
  bytes = snapshot.bytes;
  const target = checkFollow(record, bytes, previous);
  await checkReleases(target);
  console.log("Upstream production commit", snapshot.commit);
  console.log("Manifest SHA-256", record.deployment_sha256);
  console.log(
    "Panel source after build",
    "work/agent-panel-" + target.panel.commit,
  );
  if (!previous)
    console.log(
      "No site lock yet. Check the live starting versions before upgrading an existing site.",
    );
} else {
  let current;
  if (previous) {
    current = { panel: previous.panel, agent: previous.agent };
  } else {
    if (!from)
      throw Error("Initialize with --from vX.Y.Z and --agent agent-vX.Y.Z");
    const base = component(from);
    await published(from);
    const { version } = JSON.parse(
      git("show", base.commit + ":apps/agent/release.json"),
    );
    current = { panel: base, agent: { version, commit: base.commit } };
  }
  const next = {
    schema: 1,
    from: current,
    panel: panel ? component(panel) : current.panel,
    agent: agent ? component(agent, true) : current.agent,
  };
  next.sha256 = await releaseHashes(next.panel, next.agent);
  bytes = Buffer.from(JSON.stringify(next, null, 2) + "\n");
}
const lock = parseLock(bytes);
if (!check) writeFileSync(path, bytes);
console.log(
  check
    ? "Verified without writing"
    : follow
      ? "pp.site.lock.json"
      : "pp.lock.json",
  "PP",
  lock.panel.version,
  "Agent",
  lock.agent.version,
  lock.panel.version === lock.from.panel.version
    ? "Keep the current database."
    : "Review the target panel migrations and complete any required steps before promotion.",
);
