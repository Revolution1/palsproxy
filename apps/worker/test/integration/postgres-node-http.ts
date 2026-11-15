import test from "node:test";
import { nodeHTTPContract } from "../fixtures/node-http-contract.ts";
test(
  "Supabase RPC public node, Agent and DNS lifecycle",
  { timeout: 360000 },
  async (t) => {
    try {
      await nodeHTTPContract(t, "supabase_rpc");
    } catch (error) {
      const d = error as { rpcCode?: string; sqlstate?: string };
      if (d.rpcCode ?? d.sqlstate)
        t.diagnostic(`Database SQLSTATE: ${d.rpcCode ?? d.sqlstate}`);
      throw error;
    }
  },
);
