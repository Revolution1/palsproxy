import test from "node:test";
import assert from "node:assert/strict";
import { prepareDemoSubscription } from "../../../apps/web/src/features/subscriptions/model.ts";
import { initialData } from "../../../apps/web/src/demo/store.ts";
test("single-submit demo rejects inaccessible or empty sources and fixed-node drift", () => {
  const draft = {
    name: "test",
    target: "Clash Meta",
    sources: ["src-personal"],
    recipe: "balanced-v1",
  };
  assert.equal(prepareDemoSubscription(draft, initialData).length, 8);
  assert.throws(() =>
    prepareDemoSubscription({ ...draft, sources: [] }, initialData),
  );
  assert.throws(() =>
    prepareDemoSubscription({ ...draft, sources: ["missing"] }, initialData),
  );
  assert.throws(() =>
    prepareDemoSubscription(
      { ...draft, selectionMode: "fixed", nodeIds: ["missing"] },
      initialData,
    ),
  );
  assert.throws(() =>
    prepareDemoSubscription(
      { ...draft, selectionMode: "fixed", nodeIds: [] },
      initialData,
    ),
  );
  const nodes = prepareDemoSubscription(draft, initialData);
  assert.equal(
    prepareDemoSubscription(
      { ...draft, selectionMode: "fixed", nodeIds: [nodes[0]!.id] },
      initialData,
    ).length,
    1,
  );
  const revoked = structuredClone(initialData);
  revoked.sources.find((s) => s.id === "src-friends")!.sharing = "private";
  assert.throws(() =>
    prepareDemoSubscription({ ...draft, sources: ["src-friends"] }, revoked),
  );
});
