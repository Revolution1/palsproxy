import test from "node:test";
import { identityContract } from "../fixtures/identity-contract.ts";
test(
  "Supabase HTTPS RPC implements the shared product identity lifecycle",
  { timeout: 180000 },
  (t) => identityContract(t, "supabase_rpc"),
);
