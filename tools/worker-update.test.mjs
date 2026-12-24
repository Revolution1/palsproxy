import test from "node:test";
import assert from "node:assert/strict";
import { tick, reconcile } from "../apps/worker/src/updater/entry.ts";
import { openUpdate, upload } from "../apps/worker/src/updater/package.ts";
import { eligible } from "./worker-approval.mjs";
const version = (v, c) => ({ version: v, commit: c.repeat(40) });
const agent = version("1.0.0", "b");
const from = { panel: version("1.0.0", "a"), agent };
const source = {
  ...from,
  deployment_sha256: "1".repeat(64),
  deployment_commit: "2".repeat(40),
};
const target = {
  panel: version("1.0.1", "c"),
  agent,
  deployment_sha256: "3".repeat(64),
  deployment_commit: "4".repeat(40),
  site_upgrade_from: [from],
};
const gate = {
  source: source.deployment_sha256,
  target: target.deployment_sha256,
  sha256: "5".repeat(64),
};
const data = {
  deployments: [source, target],
  recommended: target.deployment_commit,
};

test("independent approval requires an explicit current, compatible panel-only path", () => {
  const clean = (action) => (action === "show" ? "workerApproval(" : "");
  assert.equal(eligible(data, gate, clean), target);
  assert.throws(() =>
    eligible(data, gate, (action) =>
      action === "show" ? "workerApproval(" : "wrangler.jsonc",
    ),
  );
  for (const change of [
    { agent: version("1.0.1", "6") },
    { site_upgrade_from: [] },
    { withdrawn: { en: "stop" } },
  ])
    assert.throws(() =>
      eligible(
        { ...data, deployments: [source, { ...target, ...change }] },
        gate,
        clean,
      ),
    );
  assert.throws(() => eligible({ ...data, recommended: null }, gate, clean));
});
test("changed bytes and missing shared assets cannot create a version", async () => {
  await assert.rejects(
    openUpdate(new ArrayBuffer(0), { worker_sha256: gate.sha256 }),
    /integrity/,
  );
  const calls = [];
  await assert.rejects(
    upload(
      { parts: new FormData(), index: { assets: {} } },
      async (path) => {
        calls.push(path);
        return { jwt: "upload", buckets: [["missing"]] };
      },
      [],
    ),
  );
  assert.deepEqual(calls, ["/assets-upload-session"]);
});
function fixture(automatic = false) {
  let state = {
    phase: "queued",
    tries: 0,
    plan: { source: { worker_version: "old" } },
  };
  const posts = [],
    events = [];
  const op = {
    live: "old",
    healthy: true,
    async traffic() {
      return {
        owned: true,
        version: this.live,
        deployment: this.live + "-deployment",
      };
    },
    async probe(next) {
      return !next || this.healthy;
    },
    async approve() {},
    async stage() {
      return "new";
    },
    async report(action) {
      events.push(action);
      return {
        automatic,
        state: "running",
        step: action === "claim" ? "preparing" : "switching",
        expires_at: Date.now() + 10000,
      };
    },
    async deploy(id) {
      posts.push(id);
      this.live = id;
      throw Error("lost response");
    },
  };
  return {
    op,
    events,
    posts,
    run: () =>
      tick(state, op, async (next) => {
        state = next;
      }),
    get state() {
      return state;
    },
  };
}
test("withdrawal after staging prevents the traffic write", async () => {
  const f = fixture(true);
  const approvals = [];
  f.op.approve = async (automatic) => {
    approvals.push(automatic);
    if (f.events.includes("checking")) throw Error();
  };
  await f.run();
  await f.run();
  assert.deepEqual(approvals, [true, true]);
  assert.deepEqual(f.posts, []);
  assert.equal(f.events.at(-1), "failed");
});
test("a lost deployment response is reconciled without a second switch", async () => {
  const f = fixture();
  await f.run();
  assert.equal(f.state.phase, "sent");
  await f.run();
  assert.equal(f.state, null);
  assert.deepEqual(f.posts, ["new"]);
  assert.equal(f.events.at(-1), "succeeded");
});
test("a healthy probe cannot settle a split or replaced deployment", async () => {
  for (const split of [true, false]) {
    const f = fixture();
    await f.run();
    f.op.probe = async () => {
      f.op.traffic = async () => {
        if (split) throw Error("Unconfirmed traffic");
        return { version: "new", deployment: "replacement", owned: false };
      };
      return true;
    };
    await f.run();
    assert.equal(f.events.at(-1), "unknown");
    assert.deepEqual(f.posts, ["new"]);
  }
});

test("a failed target restores only the original version, never overwrites a third deployment", async () => {
  for (const moved of [true, false]) {
    const f = fixture();
    f.op.healthy = false;
    await f.run();
    await f.run();
    await f.run();
    if (moved) {
      f.op.live = "other";
      await f.run();
    } else {
      await assert.rejects(f.run(), /lost response/);
      await f.run();
    }
    assert.deepEqual(f.posts, moved ? ["new"] : ["new", "old"]);
    assert.equal(f.events.at(-1), moved ? "unknown" : "failed");
  }
});

test("refresh only settles proven traffic, without a new deployment", async () => {
  const f = fixture();
  f.op.live = "new";
  const reports = [];
  f.op.report = async (action) => {
    reports.push(action);
    return {
      state: "unknown",
      step: "switching",
      updated_at: 0,
      plan: { source: { worker_version: "old" } },
    };
  };
  f.op.healthy = false;
  assert.equal(await reconcile(f.op), false);
  f.op.healthy = true;
  assert.equal(await reconcile(f.op), true);
  assert.deepEqual(reports, ["inspect", "inspect", "succeeded"]);
  assert.deepEqual(f.posts, []);
});
