import test from "node:test";
import { accessMigrationContract } from "../fixtures/access-migration-contract.ts";
import { managedSubscriptionContract } from "../fixtures/managed-subscription-contract.ts";
test("Supabase RPC managed node sharing and subscription lifecycle",{timeout:360000},async t=>{
  try { await managedSubscriptionContract(t,"supabase_rpc"); }
  catch(error){ const detail=error as {rpcCode?:string;sqlstate?:string}; if(detail.rpcCode??detail.sqlstate)t.diagnostic(`Database SQLSTATE: ${detail.rpcCode??detail.sqlstate}`); throw error; }
});

test("postgres managed node sharing and subscription lifecycle", {timeout:120000}, t => managedSubscriptionContract(t, "postgres"));

test("postgres upgrades v0.1.1 subscriptions without rotating download links", t=>accessMigrationContract(t,"postgres"));
