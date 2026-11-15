import test from "node:test";
import { subscriptionGenerationContract } from "../fixtures/subscription-generation-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} background generation and lease authorization`,
    { timeout: 360000 },
    (t) => subscriptionGenerationContract(t, provider),
  );
