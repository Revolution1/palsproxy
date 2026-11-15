import test from "node:test";
import { auditContract } from "../fixtures/audit-contract.ts";
test(
  "Supabase RPC activity and administrative audit lifecycle",
  { timeout: 240000 },
  (t) => auditContract(t, "supabase_rpc"),
);
