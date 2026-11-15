import test from "node:test";
import { sourceRefreshContract } from "./fixtures/source-refresh-contract.ts";
test("D1 creator refresh delegation lifecycle", (t) =>
  sourceRefreshContract(t, "d1"));
