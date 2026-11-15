import test from "node:test";
import { securityContract } from "../fixtures/security-contract.ts";
test(
  "native PostgreSQL security settings satisfy shared authorization and recovery",
  { timeout: 180000 },
  (t) => securityContract(t, "postgres"),
);
