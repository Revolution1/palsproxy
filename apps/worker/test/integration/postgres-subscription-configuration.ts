import test from "node:test";
import { subscriptionConfigurationContract } from "../fixtures/subscription-configuration-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} redacted preview and current caller export authorization`,
    { timeout: 360000 },
    (t) => subscriptionConfigurationContract(t, provider),
  );
