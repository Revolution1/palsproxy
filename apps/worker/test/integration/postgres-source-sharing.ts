import test from "node:test";
import { sourceSharingContract } from "../fixtures/source-sharing-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} sharing preview, atomic save and current permissions`,
    { timeout: 300000 },
    (t) => sourceSharingContract(t, provider),
  );
