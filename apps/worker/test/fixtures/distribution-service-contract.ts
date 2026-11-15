import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import {
  sourceCreateSchema,
  keyCreateSchema,
  type KeyScope,
} from "@palsproxy/contracts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { SourceService } from "../../src/services/sources.ts";
import { DistributionService } from "../../src/services/distribution.ts";
import { CredentialService } from "../../src/services/credentials.ts";
import type { Principal } from "../../src/services/principal.ts";
export async function distributionServiceContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const { env } = await identityDatabase(t, provider);
  env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  await initialize(
    instanceStore(env),
    {
      siteName: "Distribution",
      ownerName: "Owner",
      ownerEmail: "distribution@example.invalid",
    },
    "distribution-setup",
  );
  const auth = await AuthService.create(env),
    token = await auth.bootstrap(
      "distribution@example.invalid",
      "distribution-long-password",
      env.SETUP_SECRET!,
    ),
    owner = (await auth.session(token))!;
  const p: Principal = {
    id: owner.id,
    role: "owner",
    kind: "session",
    hash: await digest(token),
    created_at: owner.created_at,
  };
  const sourceService = new SourceService(env, p),
    service = new DistributionService(env, p),
    credentials = new CredentialService(env, p);
  const create = (name: string) =>
    sourceService.create(
      sourceCreateSchema.parse({
        name,
        kind: "manual",
        nodes: [
          {
            name,
            protocol: "trojan",
            server: `${name}.invalid`,
            sni: `${name}.invalid`,
            port: 443,
            password: `synthetic-${name}`,
          },
        ],
      }),
      `distribution-source-${name}`,
    );
  const a = await create("first"),
    b = await create("second");
  let ga = await service.get(a.id),
    gb = await service.get(b.id);
  assert.equal(ga.enabled, false);
  assert.equal(ga.active_ip_count, 0);
  assert.equal(ga.index_ready, true);
  async function key(ids: string[], scopes: KeyScope[], name: string) {
    const input = keyCreateSchema.parse({
      name,
      scopes,
      resource_policy: {
        sources: { existing_ids: ids, allow_create: false },
        groups: { existing_ids: [], allow_create: false },
        members: { existing_ids: [] },
      },
      expires_in_days: 1,
    });
    const k = await credentials.createKey(input, `distribution-key-${name}`);
    const actor: Principal = {
      ...p,
      kind: "key",
      key_id: k.key.id,
      hash: await digest(k.token),
      scopes,
      policy: input.resource_policy,
    };
    return { id: k.key.id, svc: new DistributionService(env, actor) };
  }
  const reader = await key([a.id, b.id], ["sources:read"], "reader");
  await assert.rejects(
    reader.svc.set(a.id, ga.revision, {
      enabled: true,
      max_unique_ips: 4,
      window_seconds: 3600,
    }),
  );
  const narrow = await key(
    [a.id],
    ["sources:read", "sources:policy"],
    "narrow",
  );
  await assert.rejects(narrow.svc.merge(a.id, ga.revision, b.id, gb.revision));
  await service.set(a.id, ga.revision, {
    enabled: true,
    max_unique_ips: 7,
    window_seconds: 7200,
  });
  await assert.rejects(
    service.set(a.id, ga.revision, {
      enabled: false,
      max_unique_ips: 7,
      window_seconds: 7200,
    }),
  );
  await service.set(b.id, gb.revision, {
    enabled: true,
    max_unique_ips: 3,
    window_seconds: 3600,
  });
  ga = await service.get(a.id);
  gb = await service.get(b.id);
  const now = Math.floor(Date.now() / 1000);
  const rows = [
    [ga.id, "same", now - 20],
    [gb.id, "same", now - 10],
    [ga.id, "first", now - 30],
    [gb.id, "second", now - 40],
    [ga.id, "expired", now - 10000],
  ];
  if (env.PG)
    await env.PG.transaction(async (tx) => {
      for (const row of rows)
        await tx.query(
          "INSERT INTO source_ip_issues(group_id,ip_key,last_issued_at) VALUES($1,$2,$3)",
          row,
        );
    });
  else
    await env.DB!.batch(
      rows.map((row) =>
        env
          .DB!.prepare(
            "INSERT INTO source_ip_issues(group_id,ip_key,last_issued_at) VALUES(?,?,?)",
          )
          .bind(...row),
      ),
    );
  await service.merge(a.id, ga.revision, b.id, gb.revision);
  const merged = await service.get(a.id);
  assert.equal(merged.id, gb.id);
  assert.equal(merged.enabled, true);
  assert.equal(merged.max_unique_ips, 3);
  assert.equal(merged.window_seconds, 7200);
  assert.equal(merged.active_ip_count, 3);
  assert.deepEqual(merged.effective_policy, {
    enabled: true,
    max_unique_ips: 3,
    window_seconds: 7200,
  });
  assert.deepEqual(merged.sources.map((s) => s.id).sort(), [a.id, b.id].sort());
  await assert.rejects(narrow.svc.get(a.id));
  await assert.rejects(
    narrow.svc.set(a.id, merged.revision, {
      enabled: false,
      max_unique_ips: 999,
      window_seconds: 300,
    }),
  );
  const allowed = await key(
    [a.id, b.id],
    ["sources:read", "sources:policy"],
    "both",
  );
  const competing = await Promise.allSettled([
    allowed.svc.set(a.id, merged.revision, {
      enabled: true,
      max_unique_ips: 2,
      window_seconds: 7200,
    }),
    allowed.svc.set(b.id, merged.revision, {
      enabled: true,
      max_unique_ips: 1,
      window_seconds: 7200,
    }),
  ]);
  assert.equal(competing.filter((r) => r.status === "fulfilled").length, 1);
  const latest = await service.get(a.id);
  assert.equal(latest.revision, merged.revision + 1);
  assert.equal(latest.active_ip_count, 3);
  await credentials.revokeKey(allowed.id);
  await assert.rejects(
    allowed.svc.set(a.id, latest.revision, {
      enabled: false,
      max_unique_ips: 999,
      window_seconds: 300,
    }),
  );
  const history = env.PG
    ? await env.PG.transaction((tx) =>
        tx.first<{ last_issued_at: number }>(
          "SELECT last_issued_at::INTEGER FROM source_ip_issues WHERE group_id=$1 AND ip_key='same'",
          [gb.id],
        ),
      )
    : await env
        .DB!.prepare(
          "SELECT last_issued_at FROM source_ip_issues WHERE group_id=? AND ip_key='same'",
        )
        .bind(gb.id)
        .first<{ last_issued_at: number }>();
  assert.equal(history?.last_issued_at, now - 10);
  assert.equal(await service.repo.group("missing-source"), null);
}
