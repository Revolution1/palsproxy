import test from "node:test";
import { recipeServiceContract } from "../fixtures/recipe-service-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} asset versions, subscription binding and atomic permission`,
    { timeout: 360000 },
    (t) => recipeServiceContract(t, provider),
  );
