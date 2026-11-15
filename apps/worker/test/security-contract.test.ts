import test from "node:test";
import { securityContract } from "./fixtures/security-contract.ts";
test("D1 security settings retain the shared lifecycle", (t) =>
  securityContract(t, "d1"));
