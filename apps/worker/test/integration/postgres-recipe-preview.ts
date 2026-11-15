import test from "node:test";
import { recipePreviewContract } from "../fixtures/recipe-preview-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} recipe preview and final authority`,
    { timeout: 360000 },
    (t) => recipePreviewContract(t, provider),
  );
