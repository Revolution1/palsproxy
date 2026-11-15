import test from "node:test";
import { distributionServiceContract } from "../fixtures/distribution-service-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} shared distribution policy and merge contract`,
    { timeout: 240000 },
    (t) => distributionServiceContract(t, provider),
  );
