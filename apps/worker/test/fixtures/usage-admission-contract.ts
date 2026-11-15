import { compileStoredRecipe } from "../../src/services/recipe-compiler.ts";
import { runQuickJSRecipe } from "../../src/adapters/recipe-quickjs.ts";
import { scriptExecutionStore } from "../../src/repositories/script-executions.ts";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { identityDatabase } from "./identity-database.ts";
import { usageBudgetStore } from "../../src/repositories/usage-budgets.ts";
export async function usageAdmissionContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const { env } = await identityDatabase(t, provider);
  const execute = async (sql: string) => {
    if (env.PG) return env.PG.transaction((tx) => tx.query(sql));
    return env.DB!.prepare(sql).run();
  };
  const budget = usageBudgetStore(env);
  await execute("UPDATE usage_policy SET daily_fetches=3,daily_scripts=1");
  const results = await Promise.allSettled(
    Array.from({ length: 8 }, () => budget.admit("fetches")),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 3);
  for (const result of results)
    if (result.status === "rejected")
      assert.equal(result.reason.code, "usage_budget_exceeded");
  assert.equal(await budget.admit("scripts"), 1);
  await assert.rejects(budget.admit("scripts"), {
    code: "usage_budget_exceeded",
  });
  await execute("UPDATE usage_policy SET daily_fetches=1");
  await assert.rejects(budget.admit("fetches"), {
    code: "usage_budget_exceeded",
  });
  await execute("UPDATE usage_policy SET daily_fetches=4");
  assert.equal(await budget.admit("fetches"), 4);
  await execute("UPDATE usage_daily SET day=day-1 WHERE metric='fetches'");
  assert.equal(await budget.admit("fetches"), 1);
  assert.equal(await budget.admit("builds"), 1);
  assert.equal(await budget.admit("requests"), 1);
  await assert.rejects(
    budget.admit("invalid" as never),
    /Unknown usage metric/,
  );
  if (env.PG) {
    const state = await env.PG.transaction((tx) =>
      tx.query<{ admitted: number }>(
        "SELECT admitted FROM usage_daily WHERE metric='fetches' ORDER BY day",
      ),
    );
    assert.deepEqual(
      state.rows.map((r) => r.admitted),
      [4, 1],
    );
    const permissions = await env.PG.transaction((tx) =>
      tx.query<{ allowed: boolean }>(
        "SELECT has_function_privilege(role_name, 'usage_admit_v1(jsonb)', 'execute') AS allowed FROM (VALUES('anon'),('authenticated')) AS roles(role_name) WHERE EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name)",
      ),
    );
    for (const row of permissions.rows) assert.equal(row.allowed, false);
  }
  // Exercise the shared compiler with actual isolated WASM and Trojan metadata.
  await execute("UPDATE usage_policy SET daily_scripts=3");
  let executions = 0;
  env.RECIPE_RUNNER = async (source, nodes, params) => {
    executions++;
    return runQuickJSRecipe(source, nodes, undefined, params);
  };
  const nodes = [
    {
      source_id: crypto.randomUUID(),
      node_id: crypto.randomUUID(),
      node: {
        name: "Trojan",
        protocol: "trojan" as const,
        udp: true,
        alpn: [],
        server: "synthetic.invalid",
        port: 443,
        sni: "synthetic.invalid",
        password: "PRIVATE-TEST-PASSWORD",
      },
    },
  ];
  const source = `export default ctx=>{if('password' in ctx.nodes[0] || typeof fetch !== 'undefined')throw Error('unsafe');return {sdk_version:'1',target:'clash-meta',nodes:ctx.nodes.map(n=>({ref:n.ref})),groups:[{id:'all',name:'All',type:'select',members:ctx.nodes.map(n=>({kind:'node',ref:n.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'all'}}]}}`;
  const payload = {
    kind: "script" as const,
    language: "javascript" as const,
    source,
  };
  const result = await compileStoredRecipe(env, payload, nodes);
  assert.equal(result.plan.nodes.length, 1);
  await assert.rejects(
    compileStoredRecipe(
      env,
      {
        ...payload,
        source: "export default ()=>{throw Error('PRIVATE-TEST-ERROR')}",
      },
      nodes,
    ),
    { code: "script_failed" },
  );
  await assert.rejects(compileStoredRecipe(env, payload, nodes), {
    code: "usage_budget_exceeded",
  });
  assert.equal(executions, 2);
  const rows = env.PG
    ? (
        await env.PG.read((tx) =>
          tx.query<{ id: string; state: string; error_code: string | null }>(
            "SELECT * FROM script_execution_runs ORDER BY state",
          ),
        )
      ).rows
    : (
        await env
          .DB!.prepare("SELECT * FROM script_execution_runs ORDER BY state")
          .all<{ id: string; state: string; error_code: string | null }>()
      ).results;
  assert.deepEqual(
    rows.map((r) => r.state),
    ["failed", "succeeded"],
  );
  assert.equal(rows[0].error_code, "script_execution_failed");
  assert.equal(rows[1].error_code, null);
  assert(!JSON.stringify(rows).includes("PRIVATE-TEST"));
  const store = scriptExecutionStore(env);
  await store.finish(rows[0].id, false);
  const terminal = env.PG
    ? await env.PG.read((tx) =>
        tx.first<{ state: string }>(
          "SELECT state FROM script_execution_runs WHERE id=$1",
          [rows[0].id],
        ),
      )
    : await env
        .DB!.prepare("SELECT state FROM script_execution_runs WHERE id=?")
        .bind(rows[0].id)
        .first<{ state: string }>();
  assert.equal(terminal?.state, "failed");
  // Cleanup uses the deployment batch, not an unbounded delete or a fixed provider quota.
  env.DATABASE_LIMITS_JSON = JSON.stringify({ retention_batch_rows: 1 });
  await execute("UPDATE script_execution_runs SET started_at=0");
  const retainedCount = async () =>
    env.PG
      ? Number(
          (await env.PG.read((tx) =>
            tx.first<{ n: string }>(
              "SELECT COUNT(*) n FROM script_execution_runs WHERE started_at=0",
            ),
          ))!.n,
        )
      : Number(
          await env
            .DB!.prepare(
              "SELECT COUNT(*) n FROM script_execution_runs WHERE started_at=0",
            )
            .first("n"),
        );
  await scriptExecutionStore(env).start();
  assert.equal(await retainedCount(), 1);
  await scriptExecutionStore(env).start();
  assert.equal(await retainedCount(), 0);
  env.DATABASE_LIMITS_JSON = JSON.stringify({ retention_batch_rows: 0 });
  assert.throws(() => scriptExecutionStore(env), {
    code: "database_configuration_invalid",
  });
}
