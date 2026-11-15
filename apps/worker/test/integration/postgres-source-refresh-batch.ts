import test from "node:test";
import { sourceRefreshBatchContract } from "../fixtures/source-refresh-batch-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(`${provider} bounded refresh invalidation`, { timeout: 180000 }, (t) =>
    sourceRefreshBatchContract(t, provider),
  );
