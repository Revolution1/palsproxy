import test from "node:test";
import assert from "node:assert/strict";
import { candidateFile, candidateVersion } from "./candidate.mts";
import { latestCandidate, requireAcceptance } from "./candidate-gate.mjs";
import { parseLock } from "./deployment.mjs";
import lock from "../pp.lock.json" with { type: "json" };

const version = "1.0.4",
  tag = "v1.0.4-rc.10",
  commit = "a".repeat(40);
test("candidate derives only the exact target version, never history or the stable lock", () => {
  for (const invalid of [
    "v1.0.4-rc.0",
    "v1.0.4-rc.01",
    "v1.0.4-rc",
    "v1.0.4",
    "v1.0.5-rc.1",
    "v1.0.4-preview.1",
  ])
    assert.throws(() => candidateVersion(invalid, version));
  assert.throws(() => candidateVersion(tag, "1.0.4-rc.1"));
  const records = [
    { version, en: ["1.0.4"], "zh-CN": ["1.0.4"] },
    { version: "1.0.3" },
  ];
  const derived = candidateFile(JSON.stringify(records, null, 2), tag);
  assert.deepEqual(JSON.parse(derived), [
    { ...records[0], version: tag.slice(1) },
    records[1],
  ]);
  const invalid = structuredClone(lock);
  invalid.panel.version = tag.slice(1);
  assert.throws(() => parseLock(JSON.stringify(invalid)), /stable/);
});
test("newest RC wins numerically even before its release, including annotated tags", () => {
  const ref = "refs/tags/" + tag,
    other = "b".repeat(40);
  const refs = [
    other + "\t" + ref,
    commit + "\t" + ref + "^{}",
    other + "\trefs/tags/v1.0.4-rc.9",
    other + "\trefs/tags/v1.0.3-rc.111",
  ].join("\n");
  assert.deepEqual(latestCandidate(version, refs), { tag, commit });
  assert.throws(() => latestCandidate("1.0.5", refs));
});
test("promotion requires the latest matching successful cloud job and actual test step", () => {
  const now = Date.now(),
    at = (ms) => new Date(now - ms).toISOString();
  const run = {
    display_title: tag,
    id: 31,
    run_attempt: 2,
    event: "workflow_dispatch",
    head_sha: commit,
    status: "completed",
    conclusion: "success",
  };
  const job = {
    name: "accept",
    head_sha: commit,
    run_id: 31,
    run_attempt: 2,
    conclusion: "success",
    started_at: at(4000),
    completed_at: at(2000),
    steps: [{ name: "Verify isolated upgrade paths", conclusion: "success" }],
  };
  const evidence = {
    tag,
    commit,
    now,
    release: { published_at: at(5000) },
    runs: [run],
    jobs: [job],
  };
  requireAcceptance(evidence);
  for (const change of [
    { jobs: [] },
    { runs: [] },
    { tag: "v1.0.4-rc.11" },
    { commit: "b".repeat(40) },
    { now: now + 7 * 86400_000 },
    { release: { published_at: at(20) } },
    ...[
      { event: "push" },
      { status: "in_progress" },
      { conclusion: "cancelled" },
      { conclusion: "failure" },
    ].map((delta) => ({ runs: [{ ...run, ...delta }, run] })),
    ...[
      { conclusion: "skipped" },
      { head_sha: "other" },
      { run_attempt: 1 },
      { run_id: 99 },
      { completed_at: null },
      { steps: [] },
      { steps: [{ ...job.steps[0], conclusion: "skipped" }] },
    ].map((delta) => ({ jobs: [{ ...job, ...delta }] })),
  ])
    assert.throws(
      () => requireAcceptance({ ...evidence, ...change }),
      /acceptance/,
    );
});
