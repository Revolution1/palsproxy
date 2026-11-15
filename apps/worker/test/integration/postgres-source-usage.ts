import test from "node:test";
import { sourceUsageContract } from "../fixtures/source-usage-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} source usage owner observations`,
    { timeout: 360000 },
    (t) => sourceUsageContract(t, provider),
  );
