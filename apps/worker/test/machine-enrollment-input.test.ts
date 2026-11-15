import test from "node:test";
import assert from "node:assert/strict";
import { PgMachineEnrollment } from "../src/repositories/postgres/machine-enrollment.ts";
test("invalid enrollment recovery identity is rejected before database access", async () => {
  const repo = new PgMachineEnrollment({});
  for (const args of [
    ["bad", "a".repeat(64), 1],
    ["a".repeat(64), "bad", 1],
    ["a".repeat(64), "b".repeat(64), -1],
    ["a".repeat(64), "b".repeat(64), NaN],
  ] as const)
    assert.equal(await repo.recoverEnrollment(args[0], args[1], args[2]), null);
});
