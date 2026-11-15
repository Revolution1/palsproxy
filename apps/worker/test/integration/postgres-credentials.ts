import test from "node:test";
import { credentialContract } from "../fixtures/credential-contract.ts";
test(
  "Native PG site settings and API credentials lifecycle",
  { timeout: 240000 },
  (t) => credentialContract(t, "postgres"),
);
