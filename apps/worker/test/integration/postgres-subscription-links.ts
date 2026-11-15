import test from "node:test";
import { subscriptionLinksContract } from "../fixtures/subscription-links-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} named links and credential revocation`,
    { timeout: 360000 },
    (t) => subscriptionLinksContract(t, provider),
  );
