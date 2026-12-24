import test from "node:test";
import assert from "node:assert/strict";
import { candidateFile, candidateVersion } from "./candidate.mts";
import { latestCandidate, requireAcceptance } from "./candidate-gate.mjs";
import { parseLock, workersBuildCommit } from "./deployment.mjs";
import currentLock from "../pp.lock.json" with { type: "json" };

const lock = {
  ...currentLock,
  panel: { ...currentLock.panel, version: "1.0.3" },
};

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

test("approval follows the latest rehearsal for this exact published candidate", () => {
  const now = Date.now(),
    at = (ms) => new Date(now - ms).toISOString();
  const run = {
    display_title: "Rehearse " + tag,
    id: 31,
    run_attempt: 2,
    event: "workflow_dispatch",
    created_at: at(6000),
    head_sha: commit,
    status: "completed",
    conclusion: "success",
  };
  const job = {
    name: "candidate",
    head_sha: commit,
    run_id: 31,
    run_attempt: 2,
    conclusion: "success",
    started_at: at(5000),
    completed_at: at(4000),
    steps: [
      {
        name: "Rehearse candidate on disposable PostgreSQL",
        conclusion: "success",
      },
    ],
  };
  const confirm = {
    ...run,
    id: 32,
    display_title: "Confirm " + tag,
    actor: { login: "Revolution1" },
    run_attempt: 1,
    created_at: at(3000),
  };
  const accepted = {
    ...job,
    run_id: 32,
    run_attempt: 1,
    started_at: at(2000),
    completed_at: at(1000),
    steps: [
      {
        name: "Verify owner confirmation and live candidate",
        conclusion: "success",
      },
    ],
  };
  const evidence = {
    tag,
    commit,
    now,
    release: { published_at: at(7000) },
    runs: [confirm, run],
    jobs: [job, accepted],
  };
  requireAcceptance(evidence);
  requireAcceptance({
    ...evidence,
    rehearsalOnly: true,
    runs: [run],
    jobs: [job],
  });
  for (const change of [
    { runs: [run] },
    { runs: [confirm] },
    { jobs: [job] },
    { jobs: [accepted] },
    { tag: "v1.0.4-rc.11" },
    { commit: "b".repeat(40) },
    { now: now + 7 * 86400_000 },
    { release: { published_at: at(20) } },
    ...[
      { event: "push" },
      { conclusion: "failure" },
      { status: "in_progress" },
    ].map((delta) => ({ runs: [{ ...run, ...delta }, confirm, run] })),
    ...[
      { actor: { login: "someone" } },
      { created_at: at(5500) },
      { run_attempt: 2 },
      { conclusion: "cancelled" },
    ].map((delta) => ({ runs: [{ ...confirm, ...delta }, run, confirm] })),
    ...[
      { conclusion: "skipped" },
      { run_attempt: 1 },
      { completed_at: null },
      { steps: [] },
      { completed_at: at(2800) },
    ].map((delta) => ({ jobs: [{ ...job, ...delta }, accepted] })),
  ])
    assert.throws(
      () => requireAcceptance({ ...evidence, ...change }),
      /acceptance/,
    );
});

import { requireOwner, verifyServingTrial } from "./confirm-trial.mjs";
import {
  personalBuild,
  verifyProductionBuild,
  trialTarget,
  followsRelease,
  checkUpstreamRelease,
} from "./site-trial.mjs";
import {
  checkDeploymentTarget,
  matchesPersonalSite,
} from "./worker-settings.mjs";

test("only deliberate fresh owner dispatch can confirm; trial cannot be a fork or a downgrade", () => {
  const env = {
    GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_REPOSITORY: "Revolution1/palsproxy",
    GITHUB_ACTOR: "Revolution1",
    GITHUB_TRIGGERING_ACTOR: "Revolution1",
    GITHUB_RUN_ATTEMPT: "1",
    GITHUB_REF: "refs/tags/" + tag,
    GITHUB_SHA: commit,
    RC_CONFIRM: tag,
  };
  requireOwner(env, tag, commit);
  for (const key of Object.keys(env))
    assert.throws(() => requireOwner({ ...env, [key]: "other" }, tag, commit));
  assert.equal(
    personalBuild({
      WORKERS_CI_BRANCH: "production",
      INSTANCE_BRANCH: "production",
    }),
    true,
  );
  assert.equal(
    personalBuild({
      WORKERS_CI_BRANCH: "main",
      INSTANCE_BRANCH: "main",
      PP_TRIAL_ENABLED: "true",
    }),
    false,
  );
  assert.throws(() => trialTarget({ custom: true, lock }, tag, version));
  assert.throws(() => trialTarget({ lock }, tag, lock.panel.version));
});

test("a production hook without a push SHA still needs a build UUID and the exact upstream checkout", () => {
  const branch = {
    WORKERS_CI_BRANCH: "production",
    INSTANCE_BRANCH: "production",
  };
  const hook = { ...branch, WORKERS_CI_BUILD_UUID: crypto.randomUUID() };
  const other = "b".repeat(40);
  const check = (env, checkout = commit, remote = commit) =>
    verifyProductionBuild(commit, env, checkout, remote);
  check({ ...branch, WORKERS_CI_COMMIT_SHA: commit });
  check(hook);
  check({ ...hook, WORKERS_CI_COMMIT_SHA: "" });
  const byName = { ...hook, WORKERS_CI_COMMIT_SHA: "production" };
  check(byName);
  assert.throws(() => check(byName, commit, other), /production head/);
  assert.throws(() => check({ ...byName, WORKERS_CI_BUILD_UUID: "" }), /UUID/);
  assert.throws(
    () => check({ ...hook, WORKERS_CI_COMMIT_SHA: "main" }),
    /differs/,
  );
  assert.throws(() => check(branch), /UUID/);
  assert.throws(
    () => check({ ...hook, WORKERS_CI_BUILD_UUID: "invalid" }),
    /UUID/,
  );
  assert.throws(
    () => check({ ...hook, WORKERS_CI_COMMIT_SHA: other }),
    /differs/,
  );
  assert.throws(() => check({ ...hook, WORKERS_CI_BRANCH: "main" }), /branch/);
  assert.throws(() => check({ ...hook, INSTANCE_BRANCH: "main" }), /branch/);
  assert.throws(() => check(hook, other), /production head/);
  assert.throws(() => check(hook, commit, other), /production head/);
});

test("dedicated branch builds pin the real checkout and reject conflicting refs", () => {
  const env = {
    WORKERS_CI_BUILD_UUID: crypto.randomUUID(),
    WORKERS_CI_BRANCH: "site",
    WORKERS_CI_COMMIT_SHA: "site",
  };
  assert.equal(workersBuildCommit(env, commit), commit);
  assert.throws(() => workersBuildCommit(env, "site"), /full checkout/);
  for (const reported of ["HEAD", "other", "b".repeat(40)]) {
    assert.throws(
      () =>
        workersBuildCommit({ ...env, WORKERS_CI_COMMIT_SHA: reported }, commit),
      /differs/,
    );
  }
  const sha = "b".repeat(40);
  assert.throws(
    () =>
      workersBuildCommit(
        { ...env, WORKERS_CI_BRANCH: sha, WORKERS_CI_COMMIT_SHA: sha },
        commit,
      ),
    /differs/,
  );
});

test("new stable installs skip live reads; only identical rebuilds skip upgrade approval", async () => {
  const release = {
    channel: "stable",
    version,
    commit,
    agent_version: lock.agent.version,
    agent_commit: lock.agent.commit,
    deployment_sha256: "f".repeat(64),
  };
  const unexpected = () => assert.fail("unexpected live read or approval");
  assert.equal(
    await checkUpstreamRelease(undefined, release, unexpected, unexpected),
    true,
  );
  await assert.rejects(
    checkUpstreamRelease(
      undefined,
      { ...release, channel: "preview" },
      unexpected,
      unexpected,
    ),
    /existing/,
  );
  for (const panel of [
    release,
    { ...release, channel: "preview", version: tag.slice(1) },
  ]) {
    const live = async () => ({ panel });
    assert.equal(
      await checkUpstreamRelease("1", panel, live, unexpected),
      true,
    );
    for (const key of Object.keys(panel))
      assert.equal(
        await checkUpstreamRelease(
          "1",
          { ...panel, [key]: "different" },
          live,
          () => false,
        ),
        false,
      );
  }
});
test("a saved channel wins over the bootstrap variable, including on retries and read failure", async () => {
  const origin = "https://example.invalid",
    info = { channel: "preview", version: "1.2.3-rc.2" };
  assert.equal(await followsRelease(origin, info, undefined, "true"), true);
  assert.equal(await followsRelease(origin, info, undefined, "false"), false);
  assert.equal(
    await followsRelease(origin, { channel: "stable" }, undefined, "false"),
    true,
  );
  const build = crypto.randomUUID(),
    deployment_commit = "a".repeat(40);
  await followsRelease(
    origin,
    { ...info, deployment_commit },
    "preview",
    "true",
    async (url, opts) => {
      assert.equal(opts.headers["PalsProxy-Build"], build);
      assert.equal(opts.headers["PalsProxy-Deployment"], deployment_commit);
      return Response.json({ allowed: true });
    },
    build,
  );
  const call = (allowed) => async (url, opts) => {
    assert.equal(
      url.href,
      origin + "/api/internal/release-allowed?version=1.2.3-rc.2",
    );
    assert.equal(opts.redirect, "error");
    assert.equal(opts.cache, "no-store");
    return Response.json({ allowed });
  };
  assert.equal(
    await followsRelease(origin, info, "preview", "true", call(false)),
    false,
  );
  assert.equal(
    await followsRelease(origin, info, "stable", "false", call(true)),
    true,
  );
  await assert.rejects(
    followsRelease(origin, info, "preview", "true", call("false")),
  );
  await assert.rejects(
    followsRelease(
      origin,
      info,
      "preview",
      "true",
      async () => new Response(null, { status: 503 }),
    ),
  );
});
test("live trial keeps the pinned Agent and only the matching stable panel can replace it", async () => {
  const digest = "1".repeat(64);
  const target = trialTarget(
    {
      lock,
      info: {
        agent_version: lock.agent.version,
        agent_commit: lock.agent.commit,
        deployment_sha256: digest,
        deployment_commit: commit,
      },
    },
    tag,
    version,
  );
  const panel = { ...target.info, dirty: false };
  const api = {
    release: panel.version,
    bundled_agent_version: lock.agent.version,
  };
  const site = { panel, agent: { ...lock.agent, channel: "stable" } };
  const request = async (url) =>
    Response.json(
      {
        "/release.json": panel,
        "/downloads/agent/release.json": site.agent,
        "/api/v1/capabilities": api,
        "/api/v1/system/status": { initialized: true },
      }[url.pathname],
    );
  const origin = "https://example.invalid";
  await verifyServingTrial(target, origin, request);
  await assert.rejects(checkDeploymentTarget(origin, lock, request));
  const stable = { ...target.info, channel: "stable", version };
  assert.ok(matchesPersonalSite(site, lock, stable));
  const promoted = { ...stable, commit: "d".repeat(40) };
  const nextLock = {
    ...lock,
    from: { panel: lock.panel, agent: lock.agent },
    panel: { version, commit: promoted.commit },
  };
  assert.ok(matchesPersonalSite(site, nextLock, promoted));
  assert.ok(
    !matchesPersonalSite(site, nextLock, { ...promoted, version: "1.0.5" }),
  );
  assert.ok(
    !matchesPersonalSite(site, nextLock, {
      ...promoted,
      agent_version: "2.0.0",
    }),
  );
  assert.ok(
    !matchesPersonalSite(site, lock, { ...stable, commit: "b".repeat(40) }),
  );
  assert.ok(
    matchesPersonalSite(
      { ...site, panel: { ...panel, version: version + "-rc.9" } },
      lock,
      target.info,
    ),
  );
  assert.ok(
    !matchesPersonalSite(
      { ...site, panel: { ...panel, version: version + "-rc.11" } },
      lock,
      target.info,
    ),
  );
  assert.ok(
    matchesPersonalSite(
      {
        ...site,
        panel: { ...lock.panel, channel: "stable", deployment_sha256: digest },
      },
      lock,
      target.info,
    ),
  );
  for (const change of [
    { channel: "stable" },
    { deployment_sha256: "2".repeat(64) },
    { dirty: true },
    { commit: "b".repeat(40) },
    { agent_commit: "f".repeat(40) },
  ]) {
    Object.assign(panel, change);
    await assert.rejects(verifyServingTrial(target, origin, request));
    Object.assign(panel, target.info, { dirty: false });
  }
  api.release = version;
  await assert.rejects(verifyServingTrial(target, origin, request));
});
