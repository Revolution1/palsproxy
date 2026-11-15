import { SourceReader } from "../../src/services/source-reader.ts";
import { keyCreateSchema } from "@palsproxy/contracts";
import { CredentialService } from "../../src/services/credentials.ts";
import type { Principal } from "../../src/services/principal.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { identityDatabase } from "../fixtures/identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
for (const provider of ["postgres", "supabase_rpc"] as const)
  test(
    `${provider} source writes and shared reads preserve authorization`,
    { timeout: 180000 },
    async (t) => {
      const { env } = await identityDatabase(t, provider);
      await initialize(
        instanceStore(env),
        {
          siteName: "Sources",
          ownerName: "Owner",
          ownerEmail: "sources@example.invalid",
        },
        "source-write-test",
      );
      const auth = await AuthService.create(env),
        token = await auth.bootstrap(
          "sources@example.invalid",
          "source-write-long-password",
          env.SETUP_SECRET!,
        ),
        owner = (await auth.session(token))!;
      const principal: Principal = {
        id: owner.id,
        role: "owner",
        kind: "session",
        hash: await digest(token),
        created_at: owner.created_at,
      };
      const id = crypto.randomUUID(),
        snapshot = {
          id: crypto.randomUUID(),
          sealed_nodes: "synthetic-ciphertext",
          safe_nodes: JSON.stringify([
            { id: crypto.randomUUID(), name: "Trojan", protocol: "trojan" },
          ]),
        },
        now = Math.floor(Date.now() / 1000);
      const source = {
        id,
        owner_id: owner.id,
        name: "Manual",
        kind: "manual",
        sharing: { visibility: "private", groups: [], excluded_member_ids: [] },
        record: {
          monthly_cost: null,
          currency: "USD",
          monthly_traffic_gb: null,
          notes: "",
        },
        snapshot_id: snapshot.id,
        created_at: new Date().toISOString(),
      };
      const plan = async () =>
        (await env.PG!.read((tx) =>
          tx.first<{ plan: unknown }>(
            "SELECT source_identity_plan_v1($1,$2,'[]') AS plan",
            [owner.id, id],
          ),
        ))!.plan;
      const call = async (action: string, input: unknown) =>
        (await env.PG!.transaction((tx) =>
          tx.first<{ result: unknown }>(
            "SELECT source_write_v1($1,$2::jsonb) AS result",
            [action, JSON.stringify(input)],
          ),
        ))!.result;
      const input = {
        principal,
        id,
        source,
        snapshot,
        plan: await plan(),
        audit_id: crypto.randomUUID(),
        receipt: {
          id: crypto.randomUUID(),
          request_hash: "synthetic-digest",
          resource_kind: "source",
          resource_id: id,
          response_json: JSON.stringify(source),
          response_sealed: null,
          created_at: now,
          expires_at: now + 86400,
        },
      };
      assert.deepEqual(await call("source_create", input), { data: null });
      const reader = new SourceReader(env, principal);
      const visible = await reader.get(id);
      assert.equal(visible.nodes[0].protocol, "trojan");
      assert.equal((await reader.list("")).items.length, 1);
      assert.equal((await reader.list(id)).items.length, 0);
      assert(!JSON.stringify(visible).includes("synthetic-ciphertext"));
      assert.equal(
        (await reader.repo.snapshot(snapshot.id, id))?.sealed_nodes,
        "synthetic-ciphertext",
      );
      env.DATA_ENCRYPTION_KEY = "d".repeat(64);
      const keyInput = keyCreateSchema.parse({
        name: "Source writer",
        scopes: ["sources:write"],
        resource_policy: {
          sources: { existing_ids: [id], allow_create: false },
          groups: { existing_ids: [], allow_create: false },
          members: { existing_ids: [] },
        },
        expires_in_days: 1,
      });
      const credential = await new CredentialService(env, principal).createKey(
        keyInput,
        "source-write-scoped-key",
      );
      const keyed: Principal = {
        ...principal,
        kind: "key",
        key_id: credential.key.id,
        hash: await digest(credential.token),
        scopes: keyInput.scopes,
        policy: keyInput.resource_policy,
      };
      assert.deepEqual(
        await call("source_create", { ...input, principal: keyed }),
        { error: "forbidden" },
      );
      await assert.rejects(new SourceReader(env, keyed).get(id), {
        code: "forbidden",
      });
      await env.PG!.transaction((tx) =>
        tx.query("UPDATE api_keys SET scopes='[]' WHERE id=$1", [
          credential.key.id,
        ]),
      );
      assert.deepEqual(
        await call("source_replace", {
          principal: keyed,
          id,
          snapshot: { ...snapshot, id: crypto.randomUUID() },
          plan: await plan(),
          revision: 1,
          audit_id: crypto.randomUUID(),
        }),
        { error: "forbidden" },
      );
      const next = { ...snapshot, id: crypto.randomUUID() };
      assert.deepEqual(
        await call("source_replace", {
          principal,
          id,
          snapshot: next,
          plan: await plan(),
          revision: 99,
          audit_id: crypto.randomUUID(),
        }),
        { error: "revision_conflict" },
      );
      assert.equal(
        (await env.PG!.read((tx) =>
          tx.first<{ n: string }>(
            "SELECT count(*) n FROM source_snapshots WHERE source_id=$1",
            [id],
          ),
        ))!.n,
        "1",
      );
      assert.deepEqual(
        await call("source_replace", {
          principal,
          id,
          snapshot: next,
          plan: await plan(),
          revision: 1,
          audit_id: crypto.randomUUID(),
        }),
        { data: null },
      );
      const saved = await env.PG!.read((tx) =>
        tx.first<{ revision: number; snapshot_id: string }>(
          "SELECT revision,snapshot_id FROM sources WHERE id=$1",
          [id],
        ),
      );
      assert.deepEqual(saved, { revision: 2, snapshot_id: next.id });
      await env.PG!.transaction((tx) =>
        tx.query("UPDATE sessions SET revoked_at=$1 WHERE token_hash=$2", [
          now,
          principal.hash,
        ]),
      );
      assert.deepEqual(
        await call("source_replace", {
          principal,
          id,
          snapshot: { ...next, id: crypto.randomUUID() },
          plan: await plan(),
          revision: 2,
          audit_id: crypto.randomUUID(),
        }),
        { error: "forbidden" },
      );
    },
  );
