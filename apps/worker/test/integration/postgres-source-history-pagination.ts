import test from "node:test";
import { sourceHistoryPaginationContract } from "../fixtures/source-history-pagination-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} source history pagination and revocation`,
    { timeout: 180000 },
    (t) => sourceHistoryPaginationContract(t, provider),
  );
