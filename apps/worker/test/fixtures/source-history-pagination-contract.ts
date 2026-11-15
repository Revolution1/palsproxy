import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { sourceCreateSchema, keyCreateSchema } from "@palsproxy/contracts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { SourceService } from "../../src/services/sources.ts";
import { SourceHistoryService } from "../../src/services/source-history.ts";
import { CredentialService } from "../../src/services/credentials.ts";
import type { Principal } from "../../src/services/principal.ts";
export async function sourceHistoryPaginationContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const { env } = await identityDatabase(t, provider);
  env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  await initialize(
    instanceStore(env),
    {
      siteName: "History",
      ownerName: "Owner",
      ownerEmail: "history@example.invalid",
    },
    "history-pagination-setup",
  );
  const auth = await AuthService.create(env),
    token = await auth.bootstrap(
      "history@example.invalid",
      "history-long-password",
      env.SETUP_SECRET!,
    ),
    owner = (await auth.session(token))!;
  const p: Principal = {
    id: owner.id,
    kind: "session",
    role: "owner",
    hash: await digest(token),
    created_at: owner.created_at,
  };
  const source = await new SourceService(env, p).create(
    sourceCreateSchema.parse({
      name: "History",
      kind: "manual",
      nodes: [
        {
          name: "Trojan",
          protocol: "trojan",
          server: "history.invalid",
          sni: "history.invalid",
          port: 443,
          password: "synthetic",
        },
      ],
    }),
    "history-source-create",
  );
  const ids = Array.from({ length: 55 }, () => crypto.randomUUID());
  if (env.PG)
    await env.PG.transaction((tx) =>
      tx.query(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) SELECT value,$2,'source.record_updated',$3,'2000-01-01T00:00:00.000Z' FROM jsonb_array_elements_text($1::jsonb)",
        [JSON.stringify(ids), p.id, source.id],
      ),
    );
  else
    await env
      .DB!.prepare(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) SELECT value,?,'source.record_updated',?,'2000-01-01T00:00:00.000Z' FROM json_each(?)",
      )
      .bind(p.id, source.id, JSON.stringify(ids))
      .run();
  const service = new SourceHistoryService(env, p),
    first = await service.history(source.id);
  assert.equal(first.items.length, 50);
  assert(first.next_cursor);
  const second = await service.history(source.id, first.next_cursor);
  assert.equal(second.items.length, 6);
  assert.equal(second.next_cursor, null);
  const events = [...first.items, ...second.items];
  assert.equal(new Set(events.map((e) => e.id)).size, 56);
  assert.deepEqual(
    events
      .filter((e) => e.created_at === "2000-01-01T00:00:00.000Z")
      .map((e) => e.id),
    ids
      .sort()
      .reverse()
      .map((id) => "event:" + id),
  );
  const input = keyCreateSchema.parse({
    name: "History reader",
    scopes: ["sources:read"],
    resource_policy: {
      sources: { existing_ids: [source.id], allow_create: false },
      groups: { existing_ids: [], allow_create: false },
      members: { existing_ids: [] },
    },
    expires_in_days: 1,
  });
  const credentials = new CredentialService(env, p),
    credential = await credentials.createKey(input, "history-reader-create");
  const reader = new SourceHistoryService(env, {
    ...p,
    kind: "key",
    key_id: credential.key.id,
    hash: await digest(credential.token),
    scopes: input.scopes,
    policy: input.resource_policy,
  });
  assert.equal((await reader.history(source.id)).items.length, 50);
  await credentials.revokeKey(credential.key.id);
  await assert.rejects(reader.history(source.id, first.next_cursor));
}
