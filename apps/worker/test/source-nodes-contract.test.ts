import test from "node:test";
import { sourceNodesContract } from "./fixtures/source-nodes-contract.ts";
test("D1 source node shared contract", { timeout: 120000 }, (t) =>
  sourceNodesContract(t, "d1"),
);
