import test from "node:test";
import { subscriptionServiceContract } from "../fixtures/subscription-service-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} shared subscription lifecycle and final authorization`,
    { timeout: 360000 },
    (t) => subscriptionServiceContract(t, provider),
  );
