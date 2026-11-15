import test from "node:test";
import { subscriptionConfigurationContract } from "./fixtures/subscription-configuration-contract.ts";
test("D1 redacted preview and current caller export authorization", (t) =>
  subscriptionConfigurationContract(t, "d1"));
