import test from "node:test";
import { operationsContract } from "../fixtures/operations-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} operational task control contract`,
    { timeout: 360000 },
    (t) => operationsContract(t, provider),
  );
