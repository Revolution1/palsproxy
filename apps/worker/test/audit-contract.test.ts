import test from "node:test";
import { auditContract } from "./fixtures/audit-contract.ts";
test(
  "D1 activity and administrative audit lifecycle",
  { timeout: 120000 },
  (t) => auditContract(t, "d1"),
);
