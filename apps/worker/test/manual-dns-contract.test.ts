import test from "node:test";
import { manualDNSContract } from "./fixtures/manual-dns-contract.ts";
test(
  "D1 manual DNS create, recover, update and delete",
  { timeout: 120000 },
  (t) => manualDNSContract(t, "d1"),
);
