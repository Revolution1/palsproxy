import test from "node:test";
import { identityContract } from "../fixtures/identity-contract.ts";
test(
  "real PostgreSQL implements the shared identity contract in an isolated schema",
  { timeout: 180000 },
  (t) => identityContract(t, "postgres"),
);
