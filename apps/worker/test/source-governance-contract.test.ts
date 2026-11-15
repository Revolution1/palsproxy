import test from "node:test";
import { sourceGovernanceContract } from "./fixtures/source-governance-contract.ts";
test("D1 source governance shared contract", { timeout: 120000 }, (t) =>
  sourceGovernanceContract(t, "d1"),
);
