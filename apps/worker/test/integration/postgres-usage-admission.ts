import test from "node:test";
import { usageAdmissionContract } from "../fixtures/usage-admission-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(`${provider} atomic usage admission`, { timeout: 240000 }, (t) =>
    usageAdmissionContract(t, provider),
  );
