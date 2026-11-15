import test from "node:test";
import { noticeContract } from "../fixtures/notice-contract.ts";
test(
  "Supabase RPC notices publication, audience and receipt lifecycle",
  { timeout: 240000 },
  (t) => noticeContract(t, "supabase_rpc"),
);
