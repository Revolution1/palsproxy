import test from "node:test";
import { memberDirectoryContract } from "../fixtures/member-directory-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} public directory privacy and current sharing authorization`,
    { timeout: 240000 },
    (t) => memberDirectoryContract(t, provider),
  );
