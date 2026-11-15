import test from "node:test";
import { credentialContract } from "./fixtures/credential-contract.ts";
test(
  "D1 site settings and API credentials lifecycle",
  { timeout: 120000 },
  (t) => credentialContract(t, "d1"),
);
