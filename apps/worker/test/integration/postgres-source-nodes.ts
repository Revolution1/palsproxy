import test from "node:test";
import { sourceNodesContract } from "../fixtures/source-nodes-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} source node edits and final dependency guards`,
    { timeout: 360000 },
    (t) => sourceNodesContract(t, provider),
  );
