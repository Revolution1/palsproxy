import test from "node:test";
import { noticeContract } from "../fixtures/notice-contract.ts";
test(
  "Native PG notices publication, audience and receipt lifecycle",
  { timeout: 240000 },
  (t) => noticeContract(t, "postgres"),
);
