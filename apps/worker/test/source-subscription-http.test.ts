import test from "node:test";
import { sourceSubscriptionHTTPContract } from "./fixtures/source-subscription-http-contract.ts";
test(
  "D1 public multi-source subscription lifecycle",
  { timeout: 120000 },
  (t) => sourceSubscriptionHTTPContract(t, "d1"),
);
