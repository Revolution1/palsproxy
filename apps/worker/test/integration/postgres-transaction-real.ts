import test from "node:test";
import assert from "node:assert/strict";
import { identityDatabase } from "../fixtures/identity-database.ts";
import { initialize } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
test("real pooler pins transaction and parent-child mutations to one backend", async (t) => {
  const f = await identityDatabase(t, "postgres");
  await initialize(
    instanceStore(f.env),
    {
      siteName: "Transaction pinning",
      ownerName: "Owner",
      ownerEmail: "transaction@example.invalid",
    },
    "transaction-setup-0001",
  );
  const server = await f.env.PG!.read((tx) =>
    tx.first<{ access_method: string; extension: boolean; triggers: number }>(
      "SELECT (SELECT amname FROM pg_class c JOIN pg_am a ON a.oid=c.relam WHERE c.oid='members'::regclass) AS access_method,EXISTS(SELECT 1 FROM pg_extension WHERE extname='orioledb') AS extension,(SELECT COUNT(*)::int FROM pg_trigger WHERE tgrelid='password_credentials'::regclass AND NOT tgisinternal) AS triggers",
    ),
  );
  t.diagnostic(JSON.stringify(server));
  assert.equal(server!.access_method, "heap");
  await f.env.PG!.transaction(async (tx) => {
    const before = await tx.first<{ pid: number; id: string }>(
      "SELECT pg_backend_pid() AS pid,txid_current()::text AS id",
    );
    const owner = await tx.first<{ id: string }>(
      "UPDATE members SET status='active',revision=revision+1 WHERE role='owner' RETURNING id",
    );
    const after = await tx.first<{ pid: number; id: string }>(
      "SELECT pg_backend_pid() AS pid,txid_current()::text AS id",
    );
    assert.equal(before!.pid, after!.pid);
    assert.equal(before!.id, after!.id);
    t.diagnostic(
      "Backend PID and transaction ID stayed constant across parent UPDATE.",
    );
    await tx.query(
      "INSERT INTO password_credentials(member_id,password_hash,changed_at) VALUES($1,$2,$3)",
      [owner!.id, "synthetic-transaction-test-only", 1],
    );
  });
  assert.equal(await f.count("password_credentials"), 1);
});
