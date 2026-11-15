import test from "node:test";
import { noticeContract } from "./fixtures/notice-contract.ts";
test(
  "D1 notices publication, audience and receipt lifecycle",
  { timeout: 120000 },
  (t) => noticeContract(t, "d1"),
);
