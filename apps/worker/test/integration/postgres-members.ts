import test from "node:test";
import { memberContract } from "../fixtures/member-contract.ts";
test(
  "Native PG managed members and profile lifecycle",
  { timeout: 180000 },
  (t) => memberContract(t, "postgres"),
);
