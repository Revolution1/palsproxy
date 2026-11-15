import test from "node:test";
import { subscriptionServiceContract } from "./fixtures/subscription-service-contract.ts";
test("D1 shared subscription lifecycle and final authorization", (t) =>
  subscriptionServiceContract(t, "d1"));
