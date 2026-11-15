import test from "node:test";
import assert from "node:assert/strict";
import { identityDatabase } from "../fixtures/identity-database.ts";
test(
  "PG source identity plans are owner-scoped and preserve deterministic mappings",
  { timeout: 180000 },
  async (t) => {
    const { env } = await identityDatabase(t, "postgres");
    const a = crypto.randomUUID(),
      b = crypto.randomUUID(),
      source = crypto.randomUUID();
    await env.PG!.transaction(async (tx) => {
      for (const owner of [a, b]) {
        await tx.query(
          "INSERT INTO members(id,normalized_email,display_name,role,status,created_at) VALUES($1,$2,'Owner','member','active',$3)",
          [owner, owner + "@example.invalid", new Date().toISOString()],
        );
        await tx.query(
          "INSERT INTO source_limit_groups(id,owner_id) VALUES($1,$1)",
          [owner],
        );
        await tx.query(
          "INSERT INTO source_limit_identities(owner_id,identity_key,group_id) VALUES($1,'synthetic-keyed-identity',$1)",
          [owner],
        );
      }
    });
    for (const owner of [a, b]) {
      const result = await env.PG!.read((tx) =>
        tx.first<{ plan: unknown }>(
          "SELECT source_identity_plan_v1($1,$2,$3::jsonb) AS plan",
          [owner, source, JSON.stringify(["synthetic-keyed-identity"])],
        ),
      );
      assert.deepEqual(result!.plan, {
        target: source,
        keys: ["synthetic-keyed-identity"],
        mappings: [
          { identity_key: "synthetic-keyed-identity", group_id: owner },
        ],
        groups: [{ id: owner, revision: 1 }],
      });
    }
    const empty = await env.PG!.read((tx) =>
      tx.first<{ plan: unknown }>(
        "SELECT source_identity_plan_v1($1,$2,'[]'::jsonb) AS plan",
        [a, source],
      ),
    );
    assert.deepEqual(empty!.plan, {
      target: source,
      keys: [],
      mappings: [],
      groups: [],
    });
    const snapshot = crypto.randomUUID();
    const plan = (await env.PG!.read((tx) =>
      tx.first<{ plan: unknown }>(
        "SELECT source_identity_plan_v1($1,$2,$3::jsonb) AS plan",
        [a, source, JSON.stringify(["synthetic-keyed-identity"])],
      ),
    ))!.plan;
    await env.PG!.transaction(async (tx) => {
      await tx.query(
        "INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,snapshot_id,created_at) VALUES($1,$2,'Manual','manual','private','{}','{}',$3,$4)",
        [source, a, snapshot, new Date().toISOString()],
      );
      await tx.query(
        "INSERT INTO source_snapshots(id,source_id,sealed_nodes,safe_nodes,created_at) VALUES($1,$2,'synthetic-encrypted','[]',$3)",
        [snapshot, source, new Date().toISOString()],
      );
      await tx.query(
        "INSERT INTO source_limit_groups(id,owner_id,enabled,max_unique_ips,window_seconds) VALUES($1,$2,1,8,300)",
        [source, a],
      );
      await tx.query(
        "INSERT INTO source_limit_bindings(source_id,group_id) VALUES($1,$1)",
        [source],
      );
      await tx.query(
        "UPDATE source_limit_groups SET enabled=1,max_unique_ips=3,window_seconds=600,revision=2 WHERE id=$1",
        [a],
      );
      await tx.query(
        "INSERT INTO source_ip_issues VALUES($1,'ip-hash',10),($2,'ip-hash',20)",
        [source, a],
      );
    });
    await assert.rejects(
      env.PG!.transaction(async (tx) => {
        await tx.query("UPDATE sources SET name='Must roll back' WHERE id=$1", [
          source,
        ]);
        await tx.query("SELECT source_identity_commit_v1($1,$2,$3,$4::jsonb)", [
          a,
          source,
          snapshot,
          JSON.stringify(plan),
        ]);
      }),
      { code: "database_operation_failed", sqlstate: "P0001" },
    );
    const fresh = (await env.PG!.read((tx) =>
      tx.first<{ plan: unknown }>(
        "SELECT source_identity_plan_v1($1,$2,$3::jsonb) AS plan",
        [a, source, JSON.stringify(["synthetic-keyed-identity"])],
      ),
    ))!.plan;
    await env.PG!.transaction((tx) =>
      tx.query("SELECT source_identity_commit_v1($1,$2,$3,$4::jsonb)", [
        a,
        source,
        snapshot,
        JSON.stringify(fresh),
      ]),
    );
    const merged = await env.PG!.read((tx) =>
      tx.first<{
        name: string;
        max_unique_ips: number;
        window_seconds: number;
        last_issued_at: string;
      }>(
        "SELECT s.name,g.max_unique_ips,g.window_seconds,i.last_issued_at FROM sources s JOIN source_limit_bindings b ON b.source_id=s.id JOIN source_limit_groups g ON g.id=b.group_id JOIN source_ip_issues i ON i.group_id=g.id WHERE s.id=$1",
        [source],
      ),
    );
    assert.equal(merged!.name, "Manual");
    assert.equal(merged!.max_unique_ips, 3);
    assert.equal(merged!.window_seconds, 600);
    assert.equal(Number(merged!.last_issued_at), 20);
    const identities = await env.PG!.read((tx) =>
      tx.query<{ owner_id: string; group_id: string }>(
        "SELECT owner_id,group_id FROM source_limit_identities ORDER BY owner_id",
      ),
    );
    assert.equal(
      identities.rows.find((r) => r.owner_id === a)!.group_id,
      source,
    );
    assert.equal(identities.rows.find((r) => r.owner_id === b)!.group_id, b);
    const permissions = await env.PG!.read((tx) =>
      tx.query<{ allowed: boolean }>(
        "SELECT has_function_privilege(r,'source_identity_plan_v1(text,text,jsonb)','execute') AS allowed FROM unnest(ARRAY['anon','authenticated']) AS r WHERE EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r)",
      ),
    );
    assert(permissions.rows.every((r) => !r.allowed));
  },
);
