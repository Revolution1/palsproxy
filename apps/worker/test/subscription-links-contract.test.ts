import test from "node:test";
import { subscriptionLinksContract } from "./fixtures/subscription-links-contract.ts";
test("D1 named links and credential revocation", (t) =>
  subscriptionLinksContract(t, "d1"));
