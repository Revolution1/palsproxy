import test from "node:test";
import assert from "node:assert/strict";
import { identityDatabase } from "../fixtures/identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import {
  activeRoutingRules,
  changeRoutingRules,
} from "../../src/services/routing-rules.ts";
import { saveRoutingRules } from "../../src/repositories/routing-rules.ts";

for (const provider of ["postgres", "supabase_rpc"] as const) {
  test(
    provider + " routing data, atomic authorization and rollback",
    { timeout: 360000 },
    async (t) => {
      const { env } = await identityDatabase(t, provider);
      if (provider === "postgres") {
        await env.PG!.transaction(async (tx) => {
          // A schema owner can mask missing invoker grants on Supabase.
          if (
            !(await tx.first(
              "SELECT 1 FROM pg_roles WHERE rolname='service_role'",
            ))
          )
            return;
          await tx.query("SET LOCAL ROLE service_role");
          assert.deepEqual(
            await tx.first(
              `SELECT routing_rules_v1('routing_rules_read','{}')->>'revision' AS revision,
                      has_table_privilege('routing_rules','INSERT, DELETE') AS extra`,
            ),
            { revision: "1", extra: false },
          );
          await tx.query(
            "UPDATE routing_rules SET revision=revision WHERE false",
          );
        });
      }
      const email = "admin@example.invalid";
      await initialize(
        instanceStore(env),
        { siteName: "Routing", ownerName: "Owner", ownerEmail: email },
        "site-rules-initialize",
      );
      const auth = await AuthService.create(env);
      const token = await auth.bootstrap(
        email,
        "synthetic-long-password",
        env.SETUP_SECRET!,
      );
      const owner = (await auth.session(token))!;
      const p = {
        id: owner.id,
        role: "owner" as const,
        kind: "session" as const,
        hash: await digest(token),
        created_at: owner.created_at,
      };
      const before = await activeRoutingRules(env);
      const sets = structuredClone(before.sets);
      sets.telegram.networks.push("192.0.2.0/24");
      await assert.rejects(
        saveRoutingRules(
          env,
          { ...p, hash: "invalid" },
          1,
          JSON.stringify(sets),
        ),
        { code: "forbidden" },
      );
      assert.deepEqual(await activeRoutingRules(env), before);
      await changeRoutingRules(env, p, 1, { sets }, false);
      assert.deepEqual(await activeRoutingRules(env, true), {
        revision: 2,
        sets,
        previous: before.sets,
      });
      await assert.rejects(saveRoutingRules(env, p, 1, null), {
        code: "revision_conflict",
      });
      await changeRoutingRules(env, p, 2, { rollback: true }, false);
      assert.deepEqual(await activeRoutingRules(env, true), {
        revision: 3,
        sets: before.sets,
        previous: sets,
      });
    },
  );
}
