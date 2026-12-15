import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { databaseConfig, poolLimits } from "../src/database/config.ts";
import { withDatabaseBudget } from "../src/database/budget.ts";
import { agentSlotLimit } from "../src/domain/agent-capacity.ts";
import { databaseBudgetSchema } from "@palsproxy/contracts";
const limits = {
  reads_write_reserve: 256,
  daily_write_rows: 4352,
  headroom_percent: 0,
  retention_write_reserve: 1024,
  recovery_write_reserve: 512,
  reservation_seconds: 1,
  max_pending_reservations: 2,
};
test("database deployment configuration is strict and capacity uses the same envelope", () => {
  const postgres = {
    DATABASE_PROVIDER: "postgres",
    POSTGRES_FEATURE_SET: "identity-preview",
    DATABASE_WRITE_BUDGET_MODE: "off",
    DEPLOYMENT_RESOURCE_PROFILE: "free",
  } as const;
  assert.equal(agentSlotLimit(postgres), null);
  assert.equal(agentSlotLimit({ ...postgres, DATABASE_LIMITS_JSON: '{"agent_limit":9}' }), 9);
  const defaults = databaseConfig({});
  assert.equal(agentSlotLimit({ DEPLOYMENT_RESOURCE_PROFILE: "free" }), 4);
  assert.equal(poolLimits(defaults.limits).ordinary, 38600);
  assert.equal(
    agentSlotLimit({
      DEPLOYMENT_RESOURCE_PROFILE: "free",
      DATABASE_WRITE_BUDGET_MODE: "enforce",
    }),
    3,
  );
  assert.equal(
    agentSlotLimit({
      DEPLOYMENT_RESOURCE_PROFILE: "paid",
      DATABASE_LIMITS_JSON: '{"agent_limit":17}',
    }),
    17,
  );
  assert.equal(
    agentSlotLimit({
      DEPLOYMENT_RESOURCE_PROFILE: "free",
      DATABASE_LIMITS_JSON: '{"agent_limit":2}',
    }),
    2,
  );
  for (const env of [
    { DATABASE_PROVIDER: "neon" },
    { DATABASE_WRITE_BUDGET_MODE: "observe" },
    { DATABASE_LIMITS_JSON: "{" },
    { DATABASE_LIMITS_JSON: '{"typo":1}' },
    { DATABASE_LIMITS_JSON: '{"retention_batch_rows":128}' },
    { DATABASE_LIMITS_JSON: '{"daily_write_rows":100}' },
  ])
    assert.throws(() => databaseConfig(env), {
      code: "database_configuration_invalid",
    });
});
test("SQLite DO isolates budget pools, serializes reservations and burns uncertain outcomes", async (t) => {
  const f = await circleFixture(t, { databaseBudget: JSON.stringify(limits) });
  const namespace = f.env.DATABASE_BUDGET!,
    stub = namespace.get(namespace.idFromName("database-budget"));
  const call = (body: unknown) =>
    stub.fetch("https://database-budget.internal/budget", {
      method: "POST",
      body: JSON.stringify(body),
    });
  const reportId = crypto.randomUUID();
  const report = await call({action:"reserve",id:reportId,pool:"ordinary",agentReport:true});
  assert.equal((await report.json() as {amount:number}).amount,128);
  await call({action:"settle",id:reportId,actual:0,uncertain:false});
  const ids = Array.from({ length: 8 }, () => crypto.randomUUID());
  const responses = await Promise.all(
    ids.map((id) => call({ action: "reserve", id, pool: "ordinary" })),
  );
  assert.equal(responses.filter((r) => r.ok).length, 2);
  assert.equal(responses.filter((r) => r.status === 429).length, 6);
  const accepted = ids.filter((_, i) => responses[i].ok);
  const recovery = await call({
    action: "reserve",
    id: crypto.randomUUID(),
    pool: "recovery",
  });
  assert.equal(recovery.status, 200);
  const retention = await call({
    action: "reserve",
    id: crypto.randomUUID(),
    pool: "retention",
  });
  assert.equal(retention.status, 200);
  await call({
    action: "settle",
    id: accepted[0],
    actual: 7,
    uncertain: false,
  });
  await call({
    action: "settle",
    id: accepted[0],
    actual: 7,
    uncertain: false,
  });
  let snapshot = databaseBudgetSchema.parse(
    await (await call({ action: "status" })).json(),
  );
  assert.deepEqual(
    snapshot.pools.find((p) => p.pool === "ordinary"),
    { pool: "ordinary", spent: 7, held: 1024, tripped: false, limit: 2560 },
  );
  await new Promise((resolve) => setTimeout(resolve, 1100));
  snapshot = databaseBudgetSchema.parse(
    await (await call({ action: "status" })).json(),
  );
  assert.equal(snapshot.pools.find((p) => p.pool === "ordinary")!.spent, 1031);
  await call({
    action: "settle",
    id: accepted[1],
    actual: 0,
    uncertain: false,
  });
  snapshot = databaseBudgetSchema.parse(
    await (await call({ action: "status" })).json(),
  );
  assert.equal(snapshot.pools.find((p) => p.pool === "ordinary")!.spent, 1031);
  assert.equal(
    (
      await call({
        action: "reserve",
        id: crypto.randomUUID(),
        pool: "ordinary",
        now: 0,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await stub.fetch("https://example.test/budget", {
        method: "POST",
        body: "{}",
      })
    ).status,
    404,
  );
});
test("real D1 metadata is charged, refusal precedes SQL, admin recovery remains authorized", async (t) => {
  const f = await circleFixture(t, {
    databaseBudget: JSON.stringify({ ...limits, reservation_seconds: 300 }),
  });
  await f.db
    .prepare("CREATE TABLE budget_test(id INTEGER PRIMARY KEY,value TEXT)")
    .run();
  await withDatabaseBudget(f.env, "ordinary", async (env) => {
    await env.DB!.prepare("INSERT INTO budget_test VALUES(1,'one')").run();
    assert.equal(
      await env
        .DB!.prepare("SELECT value FROM budget_test WHERE id=1")
        .first("value"),
      "one",
    );
  });
  let response = await f.request("/admin/database-budget", "owner");
  assert.equal(response.status, 200);
  let snapshot = databaseBudgetSchema.parse(await response.json());
  assert.equal(snapshot.pools.find((p) => p.pool === "ordinary")!.spent, 1);
  const namespace = f.env.DATABASE_BUDGET!,
    stub = namespace.get(namespace.idFromName("database-budget"));
  for (let i = 0; i < 2; i++)
    assert.equal(
      (
        await stub.fetch("https://database-budget.internal/budget", {
          method: "POST",
          body: JSON.stringify({
            action: "reserve",
            id: crypto.randomUUID(),
            pool: "ordinary",
          }),
        })
      ).status,
      200,
    );
  let executed = false;
  await assert.rejects(
    withDatabaseBudget(f.env, "ordinary", async (env) => {
      await env.DB!.prepare("INSERT INTO budget_test VALUES(2,'two')").run();
      executed = true;
    }),
    { code: "database_write_budget_exceeded" },
  );
  assert.equal(executed, false);
  assert.equal(
    await f.db.prepare("SELECT COUNT(*) n FROM budget_test").first("n"),
    1,
  );
  assert.equal((await f.request("/machines", "owner")).status, 200);
  const afterRead = databaseBudgetSchema.parse(await (await f.request("/admin/database-budget","owner")).json());
  assert.equal(afterRead.pools.find(p => p.pool === "ordinary")!.spent, 1);
  const counters = afterRead.pools.find(p => p.pool === "reads")!;
  assert.ok(counters.spent >= 2 && counters.spent <= 16);
  assert.equal(counters.held, 0);
  await assert.rejects(withDatabaseBudget(f.env, "ordinary", async ({DB}) => {
    await DB!.batch([DB!.prepare("SELECT 1"), DB!.prepare("DELETE FROM budget_test")]);
  }), {code:"database_write_budget_exceeded"});
  assert.equal((await f.request("/system/status", "owner")).status, 200);
  response = await f.request("/admin/database-budget", "owner");
  assert.equal(response.status, 200);
  response = await f.request("/admin/database-budget", "alice");
  assert.equal(response.status, 403);
  await withDatabaseBudget(f.env, "retention", async (env) => {
    await env.DB!.prepare("DELETE FROM budget_test WHERE id=1").run();
  });
  assert.equal(
    await f.db.prepare("SELECT COUNT(*) n FROM budget_test").first("n"),
    0,
  );
});
test("missing ledger fails closed; SQL errors burn holds and oversized costs trip the pool", async (t) => {
  const f = await circleFixture(t, {
    databaseBudget: JSON.stringify({ ...limits, reservation_seconds: 300 }),
  });
  await assert.rejects(
    withDatabaseBudget(
      { ...f.env, DATABASE_BUDGET: undefined },
      "ordinary",
      async (env) => {
        await env.DB!.prepare("SELECT 1").all();
        await env.DB!.prepare("DELETE FROM missing_budget_table").run();
      },
    ),
    { code: "database_budget_unavailable" },
  );
  await assert.rejects(
    withDatabaseBudget(f.env, "ordinary", async (env) => {
      await env.DB!.prepare("DELETE FROM missing_budget_table").all();
    }),
  );
  let status = databaseBudgetSchema.parse(
    await (await f.request("/admin/database-budget", "owner")).json(),
  );
  assert.equal(status.pools.find((p) => p.pool === "ordinary")!.spent, 1024);
  // Trigger work is visible in metadata; an underestimated statement commits once,
  // and subsequent work is refused. Do not claim a pre-execution row-cost oracle.
  await withDatabaseBudget(f.env, "ordinary", async (env) => {
    await env
      .DB!.prepare("CREATE TABLE large_budget_write(id INTEGER PRIMARY KEY)")
      .run();
    const parallel = await Promise.allSettled([
      env
        .DB!.prepare(
          "WITH RECURSIVE n(x) AS(VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<1100) INSERT INTO large_budget_write SELECT x FROM n",
        )
        .run(),
      env.DB!.prepare("INSERT INTO large_budget_write VALUES(2000)").run(),
    ]);
    assert.equal(parallel[0].status, "fulfilled");
    assert.equal(parallel[1].status, "rejected");
    await assert.rejects(env.DB!.prepare("SELECT 1").all(), {
      code: "database_write_budget_exceeded",
    });
  });
  status = databaseBudgetSchema.parse(
    await (await f.request("/admin/database-budget", "owner")).json(),
  );
  assert.equal(status.pools.find((p) => p.pool === "ordinary")!.tripped, true);
  assert.equal(
    await f.db.prepare("SELECT COUNT(*) n FROM large_budget_write").first("n"),
    1100,
  );
});

test("background schedules can be changed together with deployment triggers", async () => {
  const { backgroundLane, maintenanceTask, configuredBackgroundCrons } =
    await import("../src/domain/background-schedule.ts");
  const env = {
    BACKGROUND_CRONS_JSON:
      '{"dns":"*/10 * * * *","maintenance":"4-59/10 * * * *"}',
    DATABASE_LIMITS_JSON: '{"maintenance_slot_seconds":600}',
  };
  assert.equal(backgroundLane("*/10 * * * *", env), "dns");
  assert.throws(() => backgroundLane("*/5 * * * *", env));
  assert.deepEqual(
    [0, 1, 2].map((n) => maintenanceTask(n * 600000 + 240000, env)),
    ["sources", "renewals", "retention"],
  );
  assert.throws(() =>
    configuredBackgroundCrons({
      BACKGROUND_CRONS_JSON: '{"probes":"*/2 * * * *"}',
    }),
  );
  assert.throws(() =>
    configuredBackgroundCrons({
      BACKGROUND_CRONS_JSON: '{"unknown":"*/2 * * * *"}',
    }),
  );
  for(const value of ["42","null","[]"]) assert.throws(()=>configuredBackgroundCrons({BACKGROUND_CRONS_JSON:value}));
});

test("late results across UTC reset are conservatively charged and remain idempotent", async (t) => {
  const { DatabaseSync } = await import("node:sqlite");
  const { DatabaseBudget } = await import("../src/adapters/database-budget.ts");
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  let now = Date.parse("2026-11-12T23:59:59Z");
  t.mock.method(Date, "now", () => now);
  const state = {
    storage: {
      sql: {
        exec(query: string, ...args: (string | number)[]) {
          const statement = sqlite.prepare(query);
          const rows = statement.columns().length
            ? statement.all(...args)
            : (statement.run(...args), []);
          return {
            toArray: () => rows,
            one: () => {
              assert.equal(rows.length, 1);
              return rows[0];
            },
          };
        },
      },
      transactionSync<T>(work: () => T) {
        sqlite.exec("BEGIN");
        try {
          const result = work();
          sqlite.exec("COMMIT");
          return result;
        } catch (error) {
          sqlite.exec("ROLLBACK");
          throw error;
        }
      },
    },
  };
  // Reproduce a pool split after ordinary traffic has already been charged.
  const split = new DatabaseBudget(
    state as unknown as import("@cloudflare/workers-types").DurableObjectState,
    { DATABASE_LIMITS_JSON: "{}", DATABASE_WRITE_BUDGET_MODE: "enforce" },
  );
  const status = () => split.fetch(new Request("https://database-budget.internal/budget", {
    method: "POST", body: JSON.stringify({action: "status"}),
  })).then(async response => databaseBudgetSchema.parse(await response.json()));
  await status();
  sqlite.exec("UPDATE budget_pools SET spent=50599 WHERE pool='ordinary'");
  const adjusted = await status();
  assert.equal(adjusted.pools.find(p => p.pool === "ordinary")!.limit, 52168);
  assert.equal(adjusted.pools.find(p => p.pool === "reads")!.limit, 256);
  now += 86400000;
  assert.equal((await status()).pools.find(p => p.pool === "ordinary")!.limit, 38600);
  now -= 86400000;
  const object = new DatabaseBudget(
    state as unknown as import("@cloudflare/workers-types").DurableObjectState,
    {
      DATABASE_LIMITS_JSON: JSON.stringify(limits),
      DATABASE_WRITE_BUDGET_MODE: "enforce",
    },
  );
  const call = (body: unknown) =>
    object.fetch(
      new Request("https://database-budget.internal/budget", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );
  const id = crypto.randomUUID();
  assert.equal(
    (await call({ action: "reserve", id, pool: "ordinary" })).status,
    200,
  );
  now += 2000;
  let snapshot = databaseBudgetSchema.parse(
    await (await call({ action: "status" })).json(),
  );
  assert.equal(snapshot.day, "2026-11-13");
  assert.equal(snapshot.pools.find((p) => p.pool === "ordinary")!.held, 0);
  await call({ action: "settle", id, actual: 1100, uncertain: false });
  await call({ action: "settle", id, actual: 1100, uncertain: false });
  snapshot = databaseBudgetSchema.parse(
    await (await call({ action: "status" })).json(),
  );
  assert.equal(snapshot.pools.find((p) => p.pool === "ordinary")!.spent, 1100);
  assert.equal(
    snapshot.pools.find((p) => p.pool === "ordinary")!.tripped,
    true,
  );
  assert.equal(
    (
      await call({
        action: "reserve",
        id: crypto.randomUUID(),
        pool: "ordinary",
      })
    ).status,
    429,
  );
});
