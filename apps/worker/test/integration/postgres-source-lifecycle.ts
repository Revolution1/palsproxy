import test from "node:test";
import { sourceLifecycleContract } from "../fixtures/source-lifecycle-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} source lifecycle current impact and cancellation`,
    { timeout: 360000 },
    (t) => sourceLifecycleContract(t, provider),
  );
