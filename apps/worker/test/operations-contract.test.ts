import test from "node:test";
import { operationsContract } from "./fixtures/operations-contract.ts";
test("D1 operational task control contract", { timeout: 120000 }, (t) =>
  operationsContract(t, "d1"),
);
