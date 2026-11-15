import test from "node:test";
import { subscriptionSourceUpdatesContract } from "../fixtures/subscription-source-updates-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} subscription source update history`,
    { timeout: 360000 },
    (t) => subscriptionSourceUpdatesContract(t, provider),
  );
