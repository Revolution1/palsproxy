import test from "node:test";
import { sourceSubscriptionHTTPContract } from "../fixtures/source-subscription-http-contract.ts";
const provider =
  process.env.PALSPROXY_TEST_HTTP_PROVIDER === "supabase_rpc"
    ? "supabase_rpc"
    : "d1";
test(
  `${provider} public multi-source subscription lifecycle`,
  {
    timeout:
      process.env.PALSPROXY_TEST_BACKGROUND_CLOUD === "1"
        ? 25 * 60_000
        : 360000,
  },
  (t) =>
    sourceSubscriptionHTTPContract(
      t,
      provider,
      process.env.PALSPROXY_TEST_RPC_WORKER === "1",
    ),
);
