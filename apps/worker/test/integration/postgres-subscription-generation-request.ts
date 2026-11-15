import test from "node:test";
import { subscriptionGenerationRequestContract } from "../fixtures/subscription-generation-request-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} manual generation requests and atomic receipts`,
    { timeout: 360000 },
    (t) => subscriptionGenerationRequestContract(t, provider),
  );
