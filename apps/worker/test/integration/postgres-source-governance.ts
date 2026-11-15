import test from "node:test";
import { sourceGovernanceContract } from "../fixtures/source-governance-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} source quarantine and review lifecycle`,
    { timeout: 360000 },
    (t) => sourceGovernanceContract(t, provider),
  );
