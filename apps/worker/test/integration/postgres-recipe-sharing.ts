import test from "node:test";
import { recipeSharingContract } from "../fixtures/recipe-sharing-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} asset sharing and copy withdrawal`,
    { timeout: 360000 },
    (t) => recipeSharingContract(t, provider),
  );
