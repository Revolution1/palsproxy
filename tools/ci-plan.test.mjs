import assert from "node:assert/strict";
import test from "node:test";
import { checks } from "./ci-plan.mjs";

const changed = (...paths) => paths.map((path) => ({ path, status: "M" }));
const kinds = (files) => checks(files).map((job) => job.kind);

test("only an isolated regular manifest modification gets deployment-only verification", () => {
  assert.deepEqual(kinds(changed("pp.lock.json")), ["manifest"]);
  for (const status of ["A", "D", "T"])
    assert.ok(kinds([{ path: "pp.lock.json", status }]).includes("build"));
  for (const path of [
    "tools/deploy.mjs",
    "docs/versioning.md",
    ".github/workflows/ci.yml",
  ])
    assert.ok(kinds(changed("pp.lock.json", path)).includes("build"));
});

test("unknown changes, shared contracts, dependencies and missing bases retain all shards and Go", () => {
  const full = checks([]);
  assert.deepEqual(full.slice(0, 2), [{ kind: "build" }, { kind: "go" }]);
  const shards = full.slice(2);
  assert.ok(shards.length > 1);
  shards.forEach((task, i) =>
    assert.deepEqual(task, {
      kind: "test",
      shard: i + 1 + "/" + shards.length,
    }),
  );
  for (const path of [
    "other",
    "packages/contracts/fixtures/agent-usage.json",
    "apps/agent/go.sum",
    "package.json",
    "pnpm-lock.yaml",
    "docs/third-party/NOTICE.md",
    "apps/web\n/README.md",
  ])
    assert.deepEqual(checks(changed(path)), full);
  assert.deepEqual(
    checks(
      changed(
        "apps/worker/src/index.ts",
        "apps/web/src/app.tsx",
        "docs/versioning.md",
      ),
    ),
    [{ kind: "panel" }, ...shards],
  );
  assert.deepEqual(
    kinds(
      changed(
        "apps/web/src/main.tsx",
        "apps/web/test/model.test.ts",
        "README.md",
      ),
    ),
    ["web"],
  );
  assert.deepEqual(checks(changed("apps/web/vite.config.ts")), [
    { kind: "panel" },
    ...shards,
  ]);
  assert.deepEqual(kinds(changed("docs/subscriptions.md", "README.md")), [
    "docs",
  ]);
});
