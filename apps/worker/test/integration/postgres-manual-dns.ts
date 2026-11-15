import test from "node:test";
import { manualDNSContract } from "../fixtures/manual-dns-contract.ts";
test(
  "Supabase RPC manual DNS create, recover, update and delete",
  { timeout: 360000 },
  async (t) => {
    try {
      await manualDNSContract(t, "supabase_rpc");
    } catch (error) {
      const d = error as { rpcCode?: string; sqlstate?: string };
      if (d.rpcCode ?? d.sqlstate)
        t.diagnostic(`Database SQLSTATE: ${d.rpcCode ?? d.sqlstate}`);
      throw error;
    }
  },
);
