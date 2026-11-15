import test from "node:test";
import { sourceLifecycleContract } from "./fixtures/source-lifecycle-contract.ts";
test("D1 source lifecycle shared contract", { timeout: 120000 }, (t) =>
  sourceLifecycleContract(t, "d1"),
);
