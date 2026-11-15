import test from "node:test";
import { subscriptionDeliveryIdentityContract } from "./fixtures/subscription-delivery-identity-contract.ts";
test("D1 download identity and pinned dependencies", (t) =>
  subscriptionDeliveryIdentityContract(t, "d1"));
