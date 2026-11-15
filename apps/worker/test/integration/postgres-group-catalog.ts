import test from "node:test";
import { groupCatalogContract } from "../fixtures/group-catalog-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} group catalog transaction and current authorization`,
    { timeout: 240000 },
    (t) => groupCatalogContract(t, provider),
  );
