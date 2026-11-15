import test from "node:test";
import assert from "node:assert/strict";
import { assetApplicationDraft } from "../src/features/recipe-library/apply-draft.ts";
import type { SubscriptionInput } from "@palsproxy/contracts";

test("asset application replaces exactly one stage, preserves existing same-version parameters, and resets cross-version overrides", () => {
  const saved: SubscriptionInput = {
    name: "Travel",
    target: "clash-meta",
    inputs: [
      {
        source_id: "source",
        required: true,
        selector: { mode: "all" },
        output_aliases: { node: "Alias" },
      },
    ],
    template: { recipe_id: "template", version: 1, params: { port: 7890 } },
    script: { recipe_id: "script", version: 1, params: { group: "Keep" } },
  };
  const snapshot = structuredClone(saved);
  for (const kind of ["template", "script"] as const) {
    const same = assetApplicationDraft(saved, { id: kind, version: 1, kind });
    assert.deepEqual(same, saved);
    const next = assetApplicationDraft(saved, { id: kind, version: 2, kind });
    assert.deepEqual(next[kind], { recipe_id: kind, version: 2, params: {} });
    assert.deepEqual(
      next[kind === "template" ? "script" : "template"],
      saved[kind === "template" ? "script" : "template"],
    );
    assert.deepEqual(next.inputs, saved.inputs);
    assert.equal(next.name, saved.name);
    assert.deepEqual(
      assetApplicationDraft(saved, { id: "another", version: 1, kind })[kind],
      { recipe_id: "another", version: 1, params: {} },
    );
  }
  assert.deepEqual(saved, snapshot);
});
