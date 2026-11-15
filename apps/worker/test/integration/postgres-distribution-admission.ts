import test from "node:test";
import { distributionAdmissionContract } from "../fixtures/distribution-admission-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} shared account admission and final credential checks`,
    { timeout: 360000 },
    (t) => distributionAdmissionContract(t, provider),
  );
