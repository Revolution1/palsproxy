import test from "node:test";
import { sourceServiceContract } from "../fixtures/source-service-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} shared manual and URL source lifecycle`,
    { timeout: 240000 },
    (t) => sourceServiceContract(t, provider),
  );
