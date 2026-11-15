import test from "node:test";
import { subscriptionSourceUpdatesContract } from "./fixtures/subscription-source-updates-contract.ts";
test(
  "D1 subscription source update history contract",
  { timeout: 120000 },
  (t) => subscriptionSourceUpdatesContract(t, "d1"),
);
