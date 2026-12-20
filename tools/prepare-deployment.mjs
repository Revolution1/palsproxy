import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual, parseArgs } from "node:util";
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
  values: { panel, agent, from, follow },
} = parseArgs({
  options: {
    panel: { type: "string" },
    agent: { type: "string" },
    from: { type: "string" },
    follow: { type: "string" },
  },
});
if ([panel, agent, follow].filter(Boolean).length !== 1 || (from && !agent))
  throw Error(
    "Select --panel vX.Y.Z, --agent agent-vX.Y.Z or --follow production|<full commit>",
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
  const snapshot = productionLock(follow);
  bytes = snapshot.bytes;
  const target = parseLock(bytes);
  if (
    previous &&
    !isDeepStrictEqual(previous, target) &&
    !isDeepStrictEqual(target.from, {
      panel: previous.panel,
      agent: previous.agent,
    })
  )
    throw Error(
      "Apply the earlier deployment first. Check the panel and Agent versions.",
    );
  await checkReleases(target);
  console.log("Upstream production commit", snapshot.commit);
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
writeFileSync(path, bytes);
console.log(
  follow ? "pp.site.lock.json" : "pp.lock.json",
  "PP",
  lock.panel.version,
  "Agent",
  lock.agent.version,
  lock.panel.version === lock.from.panel.version
    ? "Keep the current database."
    : "Review the target panel migrations and complete any required steps before promotion.",
);
