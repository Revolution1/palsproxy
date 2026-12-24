import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { agentFiles } from "./release.mts";
import { checks } from "./ci-plan.mjs";
import { checkDeploymentTarget } from "./worker-settings.mjs";
import {
  approvedRecord,
  checkFollow,
  describeDeployment,
  readRecommendations,
  selectDeployment,
} from "./recommendations.mjs";
import {
  recommendationsSchema,
  recommendedDeployment,
} from "../packages/contracts/src/recommendations.ts";

const component = (version, character) => ({
  version,
  commit: character.repeat(40),
});
const agent = component("1.0.1", "a");
const before = { panel: component("1.0.1", "1"), agent };
const missed = { panel: component("1.0.2", "2"), agent };
const next = { panel: component("1.0.3", "3"), agent };
const bytes = Buffer.from(
  JSON.stringify({
    schema: 1,
    from: missed,
    ...next,
    sha256: Object.fromEntries(
      agentFiles.map((name) => [name, "a".repeat(64)]),
    ),
  }),
);
const record = describeDeployment({ commit: "4".repeat(40), bytes });
const catalog = (entry = record) =>
  recommendationsSchema.parse({
    schema: 1,
    recommended: entry.deployment_commit,
    deployments: [entry],
  });
const verified = { ...record, verified_from: [before] };
function live(current, lock, entry, api = {}) {
  const body = {
    "/release.json": {
      ...current.panel,
      channel: "stable",
      dirty: false,
      agent_version: current.agent.version,
      agent_commit: current.agent.commit,
    },
    "/api/v1/capabilities": {
      release: current.panel.version,
      bundled_agent_version: current.agent.version,
      ...api,
    },
    "/downloads/agent/release.json": { ...current.agent, channel: "stable" },
  };
  return checkDeploymentTarget(
    "https://example.invalid",
    lock,
    async (url) => Response.json(body[url.pathname]),
    entry,
  );
}

test("the public pointer identifies one accepted stable deployment", () => {
  const data = readRecommendations();
  assert.ok(data.recommended === null || recommendedDeployment(data));
  const accepted = catalog();
  assert.deepEqual(selectDeployment(accepted, "production"), record);
  assert.deepEqual(selectDeployment(accepted, "recommended"), record);
  assert.deepEqual(
    selectDeployment(accepted, record.deployment_commit),
    record,
  );
  assert.equal(
    record.deployment_sha256,
    createHash("sha256").update(bytes).digest("hex"),
  );
  assert.throws(() => selectDeployment(accepted, "0".repeat(40)));
  assert.throws(() =>
    checkFollow(record, Buffer.concat([bytes, Buffer.from("\n")]), missed),
  );
  assert.throws(() =>
    checkFollow({ ...record, panel: before.panel }, bytes, missed),
  );
  for (const change of [
    { recommended: "b".repeat(40) },
    { deployments: [record, record] },
    { schema: 2 },
    { deployments: [{ ...record, panel: component("1.0.3-rc.1", "3") }] },
    { deployments: [{ ...record, verified_from: [next] }] },
    {
      deployments: [
        {
          ...record,
          verified_from: [{ ...before, agent: component("1.0.2", "b") }],
        },
      ],
    },
  ])
    assert.throws(() =>
      recommendationsSchema.parse({ ...accepted, ...change }),
    );
});
test("local and live guards agree about exact retries, normal and explicitly tested upgrades", async () => {
  const lock = checkFollow(record, bytes, missed);
  for (const current of [missed, next]) {
    checkFollow(record, bytes, current);
    await live(current, lock, record);
  }
  assert.throws(() => checkFollow(record, bytes, before));
  await assert.rejects(live(before, lock, record));
  const accepted = selectDeployment(catalog(verified), "recommended");
  assert.deepEqual(checkFollow(accepted, bytes, before), lock);
  await live(before, lock, accepted);
  await assert.rejects(live(before, lock, accepted, { release: "1.0.2" }));
  for (const current of [
    { ...before, panel: component("1.0.1", "9") },
    { ...before, agent: component("1.0.1", "b") },
    { ...before, panel: component("1.0.4", "5") },
    { ...before, panel: component("1.0.0", "6") },
  ]) {
    assert.throws(() => checkFollow(accepted, bytes, current));
    await assert.rejects(live(current, lock, accepted));
  }
});
test("withdrawal never selects a fallback and blocks a previously selected lock", async () => {
  const blocked = {
    ...verified,
    withdrawn: { "zh-CN": "停止更新", en: "Paused" },
  };
  assert.throws(() => catalog(blocked));
  const paused = recommendationsSchema.parse({
    schema: 1,
    recommended: null,
    deployments: [blocked],
  });
  assert.equal(recommendedDeployment(paused), undefined);
  assert.throws(() => selectDeployment(paused, "recommended"), /paused/);
  assert.throws(
    () => selectDeployment(paused, record.deployment_commit),
    /withdrawn/,
  );
  assert.throws(
    () => approvedRecord(paused, verified.deployment_sha256),
    /withdrawn/,
  );
  assert.throws(() => checkFollow(blocked, bytes, missed));
  await assert.rejects(live(missed, checkFollow(record, bytes), blocked));
});
test("an isolated recommendation change checks history without triggering a release build", () => {
  const update = { path: "pp.recommended.json", status: "M" };
  assert.deepEqual(checks([update]), [{ kind: "recommendation" }]);
  assert.equal(
    checks([update, { path: "pp.lock.json", status: "M" }])[0].kind,
    "build",
  );
});
