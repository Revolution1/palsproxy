import test from "node:test";
import { managedSubscriptionContract } from "./fixtures/managed-subscription-contract.ts";
test("D1 managed node sharing and subscription lifecycle",{timeout:120000},t=>managedSubscriptionContract(t,"d1"));
