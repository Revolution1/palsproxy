import test from "node:test";
import { subscriptionGenerationContract } from "./fixtures/subscription-generation-contract.ts";
test(
  "D1 shared Trojan background generation contract",
  { timeout: 120000 },
  (t) => subscriptionGenerationContract(t, "d1"),
);
