import test from "node:test";
import assert from "node:assert/strict";
import { readSourceSelection } from "../src/lib/source-selection.ts";
test("single and batch source links deduplicate valid IDs and reject malformed or oversized input", () => {
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  assert.deepEqual(
    readSourceSelection(new URLSearchParams({ source: a }), "create"),
    { ids: [a], error: false },
  );
  assert.deepEqual(
    readSourceSelection(
      new URLSearchParams({ addSources: [a, b, a].join(",") }),
      "add",
    ),
    { ids: [a, b], error: false },
  );
  for (const value of [
    "",
    "bad",
    [a, "bad"].join(","),
    Array(51).fill(a).join(","),
  ])
    assert.equal(
      readSourceSelection(new URLSearchParams({ sources: value }), "create")
        .error,
      true,
    );
  assert.deepEqual(readSourceSelection(new URLSearchParams(), "create"), {
    ids: [],
    error: false,
  });
});
