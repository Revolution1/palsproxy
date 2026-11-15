import test from "node:test";
import { sourceRefreshContract } from "../fixtures/source-refresh-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} creator refresh delegation lifecycle`,
    { timeout: 300000 },
    async (t) => {
      try {
        await sourceRefreshContract(t, provider);
      } catch (e) {
        const error = e as {
          sqlstate?: string;
          phase?: string;
          operationIndex?: number;
        };
        t.diagnostic(
          JSON.stringify({
            sqlstate: error.sqlstate,
            phase: error.phase,
            operationIndex: error.operationIndex,
          }),
        );
        throw e;
      }
    },
  );
