import test from "node:test";
import { machineEnrollmentContract } from "../fixtures/machine-enrollment-contract.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(`${provider} machine enrollment contract`, { timeout: 360000 }, async (t) => {
    try { await machineEnrollmentContract(t, provider); } catch(error) {
      const detail=error as {rpcCode?:string;sqlstate?:string;phase?:string;operationIndex?:number};
      const code=detail.rpcCode??detail.sqlstate;
      if(code)t.diagnostic(`Database SQLSTATE: ${code}; phase=${detail.phase??"rpc"}; operation=${detail.operationIndex??"unknown"}`);
      throw error;
    }
  },
  );
