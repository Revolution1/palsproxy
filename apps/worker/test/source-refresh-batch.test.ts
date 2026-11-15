import test from "node:test";
import { sourceRefreshBatchContract } from "./fixtures/source-refresh-batch-contract.ts";
test("D1 refresh invalidation respects batch and preserves active authority", (t) =>
  sourceRefreshBatchContract(t, "d1"));
