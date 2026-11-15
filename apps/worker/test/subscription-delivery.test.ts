import test from "node:test";
import { subscriptionDeliveryContract } from "./fixtures/subscription-delivery-contract.ts";
test("D1 final subscription delivery and revocation rollback", (t) =>
  subscriptionDeliveryContract(t, "d1"));
