import test from "node:test";
import { subscriptionDeliveryContract } from "../fixtures/subscription-delivery-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} final subscription delivery and revocation rollback`,
    { timeout: 360000 },
    (t) => subscriptionDeliveryContract(t, provider),
  );
