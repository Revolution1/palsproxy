import test from "node:test";
import assert from "node:assert/strict";
import { identityDatabase } from "../fixtures/identity-database.ts";
import { SupabaseIdentity } from "../../src/adapters/supabase-identity.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import {
  activeRoutingRules,
  changeRoutingRules,
} from "../../src/services/routing-rules.ts";

for (const fromRelease of [undefined, "0.1.11", "0.1.12"] as const) {
  test(`PostgreSQL release from ${fromRelease ?? "empty database"}`, async (t) => {
    const f = await identityDatabase(t, "postgres", { fromRelease });
    const { env, installRpc } = f;
    assert.ok(installRpc && env.PG);
    const db = env.PG;
    const email = "owner@example.invalid";
    await initialize(
      instanceStore(env),
      { siteName: "Upgrade", ownerName: "Owner", ownerEmail: email },
      "release-check-initialize",
    );
    const auth = await AuthService.create(env);
    const token = await auth.bootstrap(
      email,
      crypto.randomUUID(),
      env.SETUP_SECRET!,
    );
    const owner = (await auth.session(token))!;

    // New dispatchers may refer to functions that didn't exist in 0113.
    // Reproduce the original permission failure directly on that schema.
    if (fromRelease === "0.1.12") {
      assert.equal((await activeRoutingRules(env)).revision, 1);
      await assert.rejects(
        db.transaction(async (tx) => {
          await tx.query("SET LOCAL ROLE service_role");
          await tx.query("SELECT routing_rules_v1('routing_rules_read','{}')");
        }),
        { sqlstate: "42501" },
      );
    }
    const upgraded = await f.upgrade();
    assert.equal(
      upgraded.applied,
      fromRelease
        ? upgraded.version - (fromRelease === "0.1.11" ? 112 : 113)
        : 0,
    );
    const fn = await installRpc();
    await db.transaction(async (tx) => {
      assert.deepEqual(
        await tx.first(
          `SELECT has_function_privilege('anon',$1,'EXECUTE') AS anon,
                  has_function_privilege('authenticated',$1,'EXECUTE') AS authenticated,
                  has_table_privilege('service_role','routing_rules','INSERT, DELETE') AS extra`,
          [`public.${fn}(text,jsonb,text)`],
        ),
        { anon: false, authenticated: false, extra: false },
      );
    });
    assert.equal((await auth.session(token))?.id, owner.id);
    // Only the Data API transport is substituted. Use the installed public RPC.
    env.PG_IDENTITY_RPC = new SupabaseIdentity({
      origin: "https://abcdefghijklmnopqrst.supabase.co",
      key: "sb_secret_synthetic",
      functionName: fn,
      retries: 0,
      fetcher: async (_, init) => {
        const { p_action, p_input, p_request_id } = JSON.parse(
          String(init?.body),
        );
        return db.transaction(async (tx) => {
          await tx.query("SET LOCAL ROLE service_role");
          const row = await tx.first(
            `SELECT public."${fn}"($1,$2::jsonb,$3) AS result`,
            [p_action, JSON.stringify(p_input), p_request_id],
          );
          return Response.json(row!.result);
        });
      },
    });
    const principal = {
      id: owner.id,
      role: "owner" as const,
      kind: "session" as const,
      hash: await digest(token),
      created_at: owner.created_at,
    };
    const before = await activeRoutingRules(env);
    assert.equal(before.revision, 1);
    const sets = structuredClone(before.sets);
    sets.binance.domains.push("release.example.invalid");
    await changeRoutingRules(env, principal, 1, { sets }, false);
    assert.equal((await f.upgrade()).applied, 0);
    assert.equal(await installRpc(), fn);
    assert.deepEqual(await activeRoutingRules(env, true), {
      revision: 2,
      sets,
      previous: before.sets,
    });
    await changeRoutingRules(env, principal, 2, { rollback: true }, false);
    assert.deepEqual((await activeRoutingRules(env)).sets, before.sets);
  });
}
