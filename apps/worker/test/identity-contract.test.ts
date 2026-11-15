import test from "node:test";
import { identityContract } from "./fixtures/identity-contract.ts";
test("D1 identity contract remains valid through the provider-independent services", (t) =>
  identityContract(t, "d1"));
