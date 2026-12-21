import test from "node:test";
import assert from "node:assert/strict";
import { z } from "@palsproxy/contracts";
import { readMany } from "../src/repositories/postgres/batch-reads.ts";
import { PgManagedSources } from "../src/repositories/postgres/managed-sources.ts";
import { SupabaseIdentity } from "../src/adapters/supabase-identity.ts";
const options = {
  origin: "https://abcdefghijklmnopqrst.supabase.co",
  key: "sb_secret_synthetic_test_only",
};
test("Supabase RPC never follows redirects or replays unknown network outcomes", async () => {
  let calls = 0;
  const rpc = new SupabaseIdentity({
    ...options,
    fetcher: async (url, init) => {
      calls++;
      assert.equal(init?.redirect, "manual");
      assert.equal(new Headers(init?.headers).get("apikey"), options.key);
      throw Error("secret response must not escape");
    },
  });
  await assert.rejects(rpc.call("instance_read", {}, z.null()), (e) => {
    assert.equal(
      (e as Error).message,
      "数据库操作结果未确认，请保留原请求标识。",
    );
    return true;
  });
  assert.equal(calls, 1);
  const redirect = new SupabaseIdentity({
    ...options,
    fetcher: async () => {
      calls++;
      return new Response(null, {
        status: 302,
        headers: { Location: "https://untrusted.invalid" },
      });
    },
  });
  await assert.rejects(redirect.call("owner", {}, z.null()), {
    code: "database_operation_failed",
  });
  assert.equal(calls, 2);
});
test("Supabase RPC retries only confirmed aborted transactions with identical payload", async () => {
  const bodies: unknown[] = [];
  let calls = 0;
  const rpc = new SupabaseIdentity({
    ...options,
    fetcher: async (_url, init) => {
      bodies.push(init?.body);
      return ++calls === 1
        ? Response.json(
            { code: "40001", message: "private SQL detail" },
            { status: 500 },
          )
        : Response.json(null);
    },
  });
  await rpc.call("bootstrap", { audit_id: "original-id" }, z.null());
  assert.equal(calls, 2);
  assert.equal(bodies[0], bodies[1]);
  const invalid = new SupabaseIdentity({
    ...options,
    fetcher: async () => Response.json({ untrusted: "shape" }),
  });
  await assert.rejects(invalid.call("owner", {}, z.null()), {
    code: "database_operation_failed",
  });
});
test("Supabase RPC rejects untrusted origins, malformed configuration and unsupported actions", async () => {
  for (const origin of [
    "http://abcdefghijklmnopqrst.supabase.co",
    "https://evil.invalid",
    "https://abcdefghijklmnopqrst.supabase.co@evil.invalid",
    "https://abcdefghijklmnopqrst.supabase.co/path",
  ])
    assert.throws(() => new SupabaseIdentity({ ...options, origin }), {
      code: "database_configuration_invalid",
    });
  const rpc = new SupabaseIdentity({
    ...options,
    fetcher: async () => {
      throw Error("must not fetch");
    },
  });
  await assert.rejects(rpc.call("exec_sql" as never, {}, z.null()), {
    code: "database_feature_unavailable",
  });
});

test("default platform fetch retains its required global receiver", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async function () {
      assert.equal(
        this,
        globalThis,
        "Platform fetch receiver must be retained",
      );
      return Response.json(null);
    };
    const rpc = new SupabaseIdentity(options);
    await rpc.call("owner", {}, z.null());
  } finally {
    globalThis.fetch = original;
  }
});

test("RPC deployment rejects SQL settings that cannot take effect per HTTP request", async () => {
  const { postgresOptions } =
    await import("../src/database/postgres-config.ts");
  const env = {
    DATABASE_PROVIDER: "postgres",
    POSTGRES_FEATURE_SET: "identity-preview",
    SUPABASE_URL: options.origin,
    SUPABASE_SECRET_KEY: options.key,
    POSTGRES_OPTIONS_JSON: '{"transport":"supabase_rpc"}',
  };
  assert.equal(postgresOptions(env).transport, "supabase_rpc");
  for (const extra of [
    { schema: "palsproxy_other" },
    { statement_timeout_ms: 5000 },
    { lock_timeout_ms: 1000 },
  ])
    assert.throws(
      () =>
        postgresOptions({
          ...env,
          POSTGRES_OPTIONS_JSON: JSON.stringify({
            transport: "supabase_rpc",
            ...extra,
          }),
        }),
      { code: "database_configuration_invalid" },
    );
});
test("RPC installer refuses another instance ownership before modifying a public function", async () => {
  const { PostgresDatabase } = await import("../src/database/postgres.ts");
  const { installSupabaseIdentity } =
    await import("../src/database/supabase-identity-install.ts");
  const statements: string[] = [];
  const db = new PostgresDatabase(
    async () => ({
      query: async <T extends Record<string, unknown>>(sql: string) => {
        statements.push(sql);
        return {
          rows: (sql.includes("obj_description")
            ? [{ marker: "another instance" }]
            : []) as unknown as T[],
          rowCount: 0,
        };
      },
      close: async () => {},
    }),
    {
      schema: "palsproxy_test_installer",
      statementTimeoutMs: 8000,
      lockTimeoutMs: 3000,
    },
  );
  await assert.rejects(installSupabaseIdentity(db), {
    code: "database_configuration_invalid",
  });
  assert.equal(
    statements.some(
      (s) => s.startsWith("CREATE OR REPLACE") || s.startsWith("REVOKE"),
    ),
    false,
  );
  await db.dispose();
});

test("profile RPC uses the ordinary payload limit", async () => {
  const rpc = new SupabaseIdentity({...options, fetcher: async () => Response.json(null)});
  await assert.rejects(rpc.call("member_profile", {bio:"A".repeat(100000)},z.null()), {code:"invalid_input"});
});

test("only directory pages accept the combined log tails of 51 machines", async () => {
  const page = { data: Array(51).fill({ heartbeat: "x".repeat(1600) }) };
  const rpc = new SupabaseIdentity({ ...options, fetcher: async () => Response.json(page) });
  await rpc.call("machine_directory", {}, z.unknown());
  await assert.rejects(rpc.call("machine_directory", { id: crypto.randomUUID() }, z.unknown()), {
    code: "database_operation_failed",
  });
  await assert.rejects(rpc.call("machine_directory", page, z.unknown()), { code: "invalid_input" });
  const oversized = new SupabaseIdentity({ ...options, fetcher: async () => Response.json("x".repeat(262144)) });
  await assert.rejects(oversized.call("machine_directory", {}, z.unknown()), { code: "database_operation_failed" });
});

test("only successful monitoring reads get larger responses, never larger requests", async () => {
  const payload = "x".repeat(600_000);
  const rpc = new SupabaseIdentity({
    ...options,
    fetcher: async () => Response.json({ data: payload }),
  });
  for (const action of [
    "machine_traffic_read",
    "machine_presence_history",
    "machine_resource_history",
  ] as const) {
    const result = await rpc.call(action, {}, z.object({ data: z.string() }));
    assert.equal(result.data.length, payload.length);
    await assert.rejects(rpc.call(action, { payload }, z.unknown()), {
      code: "invalid_input",
    });
  }
  await assert.rejects(rpc.call("machine_history_prune", {}, z.unknown()), {
    code: "database_operation_failed",
  });
  const failed = new SupabaseIdentity({
    ...options,
    fetcher: async () => Response.json({ message: payload }, { status: 500 }),
  });
  await assert.rejects(failed.call("machine_traffic_read", {}, z.unknown()), {
    code: "database_operation_failed", status: 503, retryable: true,
  });
});

test("the traffic response allows the JSON envelope over 8 MiB of batches", async () => {
  const rpc = new SupabaseIdentity({
    ...options,
    fetcher: async () => Response.json({ data: { batches: ["x".repeat(8 * 1024 * 1024)] } }),
  });
  await rpc.call("machine_traffic_read", {}, z.unknown());
});

test("oversized history streams stop at the limit and ask for a shorter range", async () => {
  const chunk = new Uint8Array(64 * 1024);
  for (const [action, limit] of [
    ["machine_traffic_read", 8 * 1024 * 1024 + chunk.length],
    ["machine_presence_history", 5 * 1024 * 1024],
    ["machine_resource_history", 12 * 1024 * 1024],
  ] as const) {
    let bytes = 0, cancelled = false;
    const rpc = new SupabaseIdentity({
      ...options,
      fetcher: async () => new Response(new ReadableStream({
        pull(controller) {
          const next = bytes < limit ? chunk : chunk.subarray(0, 1);
          controller.enqueue(next);
          bytes += next.length;
          if (bytes > limit + 1) controller.close();
        },
        cancel() { cancelled = true; },
      }, { highWaterMark: 0 })),
    });
    await assert.rejects(rpc.call(action, {}, z.unknown()), {
      code: "traffic_range_too_large", status: 409, retryable: false,
    });
    assert.equal(bytes, limit + 1);
    assert.equal(cancelled, true);
  }
});

test("credential RPC payloads are bounded by fixed actions without widening ordinary calls", async () => {
  const payload = "A".repeat(100000);
  const rpc = new SupabaseIdentity({
    ...options,
    fetcher: async () => Response.json(null),
  });
  await rpc.call("key_create", { sealed: payload }, z.null());
  await assert.rejects(
    rpc.call("key_lookup", { unexpected: payload }, z.null()),
    { code: "invalid_input" },
  );
  await assert.rejects(
    rpc.call("key_create", { sealed: payload.repeat(2) }, z.null()),
    { code: "invalid_input" },
  );
  const response = new SupabaseIdentity({
    ...options,
    fetcher: async () => Response.json({ payload: payload.repeat(10) }),
  });
  assert.equal(
    (await response.call("keys_list", {}, z.object({ payload: z.string() })))
      .payload.length,
    1000000,
  );
  await assert.rejects(response.call("key_lookup", {}, z.unknown()), {
    code: "database_operation_failed",
  });
});


test("notice pages allow the bounded contract size while ordinary responses retain their limit",async()=>{
 const rpc=new SupabaseIdentity({...options,fetcher:async()=>Response.json({payload:"a".repeat(500000)})});
 assert.equal((await rpc.call("notices_list",{},z.object({payload:z.string()}))).payload.length,500000);
 await assert.rejects(rpc.call("notice_receipt",{},z.unknown()),{code:"database_operation_failed"});
 const tooLarge=new SupabaseIdentity({...options,fetcher:async()=>Response.json({payload:"a".repeat(1100000)})});
 await assert.rejects(tooLarge.call("notices_list",{},z.unknown()),{code:"database_operation_failed"});
});

test("grouped reads preserve order, split at eight and reject incomplete or oversized results", async () => {
  const inputs = Array.from({ length: 17 }, (_, id) => ({ id }));
  const calls: string[] = [];
  const rpc = new SupabaseIdentity({
    ...options,
    fetcher: async (_, init) => {
      const { p_action, p_input, p_request_id } = JSON.parse(String(init?.body));
      assert.equal(p_request_id, "sample");
      calls.push(p_action);
      if (p_action !== "read_batch") return Response.json(p_input);
      assert.equal(p_input.action, "managed_audience");
      assert.equal(p_input.items.length, 8);
      return Response.json(p_input.items);
    },
  });
  assert.deepEqual(await readMany(rpc, "managed_audience", inputs, "sample"), inputs);
  assert.deepEqual(calls, ["read_batch", "read_batch", "managed_audience"]);
  for (const response of [[{}], [{}, "x".repeat(65537)]]) {
    const invalid = new SupabaseIdentity({ ...options, fetcher: async () => Response.json(response) });
    await assert.rejects(readMany(invalid, "managed_audience", inputs.slice(0, 2)), {
      code: "database_operation_failed",
    });
  }
});

test("only the affected managed source fails its grouped final check", async () => {
  const principal = { kind: "session", id: crypto.randomUUID(), role: "member", hash: "test", created_at: 1 } as const;
  const guards = [1, 2].map(source_revision => ({
    source_id: crypto.randomUUID(), source_revision,
    nodes: [{ machine_id: crypto.randomUUID(), node_id: crypto.randomUUID(),
      machine_revision: 1, node_revision: 1, desired_revision: 1 }],
  }));
  const rpc = new SupabaseIdentity({
    ...options,
    fetcher: async (_, init) => {
      const { p_input } = JSON.parse(String(init?.body));
      assert.equal(p_input.action, "managed_source_assert");
      for (const [index, item] of p_input.items.entries()) {
        assert.deepEqual(item.principal, principal);
        assert.deepEqual(item.expected, guards[index]);
      }
      return Response.json([{ error: "managed_source_changed" }, { data: null }]);
    },
  });
  const checks = await new PgManagedSources({ DATABASE_PROVIDER: "postgres", PG_IDENTITY_RPC: rpc }).current(principal, guards);
  assert.throws(checks[0], { code: "managed_source_changed" });
  assert.equal(checks[1](), null);
});

test("a confirmed batch overflow splits reads without replaying transport failures", async () => {
  let calls = 0;
  const rpc = new SupabaseIdentity({
    ...options,
    fetcher: async (_, init) => {
      calls++;
      const { p_action, p_input } = JSON.parse(String(init?.body));
      if (p_action === "read_batch") return new Response(new Uint8Array(8388609));
      return Response.json(p_input);
    },
  });
  const items = [{ id: "first" }, { id: "second" }];
  assert.deepEqual(await readMany(rpc, "sources_list", items), items);
  assert.equal(calls, 3);
  const failed = new SupabaseIdentity({
    ...options,
    fetcher: async () => { calls++; throw Error("offline"); },
  });
  await assert.rejects(readMany(failed, "sources_list", items), { code: "database_operation_failed" });
  assert.equal(calls, 4);
});
