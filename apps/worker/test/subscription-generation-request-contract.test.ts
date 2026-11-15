import test from "node:test";
import { subscriptionGenerationRequestContract } from "./fixtures/subscription-generation-request-contract.ts";
test("D1 manual generation request contract", { timeout: 120000 }, (t) =>
  subscriptionGenerationRequestContract(t, "d1"),
);
