import test from "node:test";
import { invitationContract } from "../fixtures/invitation-contract.ts";
test(
  "Supabase invitations preserve authorization, receipts and budgets",
  { timeout: 180000 },
  (t) => invitationContract(t, "supabase_rpc"),
);
