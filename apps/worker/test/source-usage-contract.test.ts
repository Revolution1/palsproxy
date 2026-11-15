import test from "node:test";
import { sourceUsageContract } from "./fixtures/source-usage-contract.ts";
test("D1 source usage shared contract", { timeout: 120000 }, (t) =>
  sourceUsageContract(t, "d1"),
);
