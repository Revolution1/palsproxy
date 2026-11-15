import test from "node:test";
import { subscriptionDeliveryIdentityContract } from "../fixtures/subscription-delivery-identity-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} download identity and pinned dependencies`,
    { timeout: 360000 },
    (t) => subscriptionDeliveryIdentityContract(t, provider),
  );
