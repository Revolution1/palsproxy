import { appendFileSync } from "node:fs";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import {
  keyCreateSchema,
  siteInputSchema,
  type KeyInput,
} from "@palsproxy/contracts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { CredentialService } from "../../src/services/credentials.ts";
import { SiteService } from "../../src/services/site.ts";
import { MemberService } from "../../src/services/members.ts";
import { credentialStore } from "../../src/repositories/governance.ts";
import type { Principal } from "../../src/services/principal.ts";
import app from "../../src/index.ts";
export async function credentialContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const progress = (stage: string) => {
    if (process.env.PALSPROXY_TEST_PROGRESS)
      appendFileSync(
        process.env.PALSPROXY_TEST_PROGRESS,
        provider + ":" + stage + "\n",
      );
  };
  progress("starting");
  const f = await identityDatabase(t, provider),
    env = f.env;
  env.DATA_ENCRYPTION_KEY = "b".repeat(64);
  env.POSTGRES_FEATURE_SET = "identity-preview";
  progress("database-ready");
  await initialize(
    instanceStore(env),
    {
      siteName: "Credentials parity",
      ownerName: "Owner",
      ownerEmail: "credentials-owner@example.invalid",
    },
    "credentials-setup-original",
  );
  const auth = await AuthService.create(env),
    raw = await auth.bootstrap(
      "credentials-owner@example.invalid",
      "credentials-contract-long-password",
      env.SETUP_SECRET!,
    ),
    session = (await auth.session(raw))!,
    now = Math.floor(Date.now() / 1000);
  const p: Principal = {
      id: session.id,
      role: "owner",
      kind: "session",
      hash: await digest(raw),
      created_at: session.created_at,
    },
    svc = new CredentialService(env, p),
    site = new SiteService(env, p);
  const query = async (
    sqlite: string,
    pg: string,
    args: (string | number)[] = [],
  ) => {
    if (env.PG) await env.PG.transaction((tx) => tx.query(pg, args));
    else
      await env
        .DB!.prepare(sqlite)
        .bind(...args)
        .run();
  };
  const api = (
    path: string,
    identity: string = raw,
    method = "GET",
    input?: unknown,
    headers: Record<string, string> = {},
  ) =>
    app.request(
      env.APP_ORIGIN + "/api/v1" + path,
      {
        method,
        headers: {
          ...(identity.startsWith("pp_")
            ? { Authorization: "Bearer " + identity }
            : { Cookie: "__Host-palsproxy_session=" + identity }),
          ...(method !== "GET"
            ? { Origin: env.APP_ORIGIN!, "Content-Type": "application/json" }
            : {}),
          ...headers,
        },
        body: input === undefined ? undefined : JSON.stringify(input),
      },
      env,
    );
  progress("owner-ready");
  async function join() {
    const hash = await digest("credentials-alice-invite");
    await f.invite("credentials-alice-invite", hash, p.id, now);
    const id = await authStore(env).bindGithub(
      {
        state_hash: "state",
        verifier_hash: "verifier",
        invitation_hash: hash,
        bootstrap_member_id: null,
        policy_epoch: auth.policy.github_epoch,
        expires_at: now + 60,
      },
      "credential-alice",
      "credentials-alice@example.invalid",
      "Alice",
      now,
    );
    const token = "a".repeat(64);
    await authStore(env).issue(
      await digest(token),
      id,
      "github",
      auth.policy.github_epoch,
      0,
      now,
    );
    return {
      id,
      token,
      p: {
        id,
        role: "member",
        kind: "session",
        hash: await digest(token),
        created_at: now,
      } as Principal,
    };
  }
  const alice = await join();
  const initial = await site.site(),
    prefs = siteInputSchema.parse({
      site_name: "Renamed",
      description: "Friends only",
      help_url: "https://example.invalid/help",
      default_language: "en",
      timezone: "UTC",
    });
  await site.updateSite(initial.revision, prefs);
  const updated = await site.site();
  assert.deepEqual(updated, { ...prefs, revision: initial.revision + 1 });
  await assert.rejects(
    site.updateSite(initial.revision, { site_name: "Stale" }),
    { code: "revision_conflict" },
  );
  await site.updateSite(updated.revision, { site_name: "Preserved" });
  assert.equal((await site.site()).description, prefs.description);
  await assert.rejects(new SiteService(env, alice.p).site(), {
    code: "forbidden",
  });
  const input = (overrides: Partial<KeyInput> = {}) =>
    keyCreateSchema.parse({
      name: "Test credentials",


      expires_in_days: 1,
      ...overrides,
    });
  progress("site-passed");
  const create = input(),
    command = "credentials-create-original";
  const results = await Promise.all([
    f.scoped((e) => new CredentialService(e, p).createKey(create, command)),
    f.scoped((e) => new CredentialService(e, p).createKey(create, command)),
  ]);
  progress("concurrent-create-passed");
  assert.deepEqual(results[0], results[1]);
  const key = results[0];
  assert.match(key.token, /^pp_[a-f0-9]{64}$/);
  assert.equal((await svc.keys("")).items.length, 1);
  await assert.rejects(svc.createKey(input({ name: "Conflict" }), command), {
    code: "idempotency_conflict",
  });
  assert.deepEqual(await svc.createKey(create, command), key);
  let receipt: {
    response_json: string | null;
    response_sealed: string | null;
  } | null;
  if (env.PG)
    receipt = await env.PG.read((tx) =>
      tx.first(
        "SELECT response_json,response_sealed FROM operation_receipts WHERE resource_id=$1",
        [key.key.id],
      ),
    );
  else
    receipt = await env
      .DB!.prepare(
        "SELECT response_json,response_sealed FROM operation_receipts WHERE resource_id=?",
      )
      .bind(key.key.id)
      .first();
  assert.equal(receipt!.response_json, null);
  assert.ok(
    receipt!.response_sealed && !receipt!.response_sealed.includes(key.token),
  );
  assert.equal((await api("/admin/site", key.token)).status, 200);
  assert.ok((await svc.keys("")).items[0].last_used_at);
  assert.equal((await api("/api-keys", key.token)).status, 403);
  assert.equal(
    (
      await api("/api-keys", key.token, "POST", create, {
        "Idempotency-Key": "credentials-key-escalate",
      })
    ).status,
    403,
  );
  const wrongOrigin = await api("/admin/site", key.token, "GET", undefined, {
    Origin: "https://other.example.invalid",
  });
  assert.equal(wrongOrigin.status, 403);
  const readKey = await svc.createKey(
    input({  }),
    "credentials-readonly-original",
  );
  assert.equal((await api("/admin/site", readKey.token)).status, 200);
  assert.equal(keyCreateSchema.safeParse({ name: "Missing expiry" }).success, false);
  const memberInput = input({ expires_in_days: null });
  const memberKey = await svc.createKey(
    memberInput,
    "credentials-member-original",
  );
  assert.equal(memberKey.key.expires_at, null);
  assert.equal((await svc.keys("")).items.find(k => k.id === memberKey.key.id)?.expires_at, null);
  await assert.rejects(svc.deleteKey(memberKey.key.id), { code: "revision_conflict" });
  const list = await api("/admin/members", memberKey.token);
  assert.equal(list.status, 200);
  assert.deepEqual(
    (await list.json()).items.map((m: { id: string }) => m.id).sort(),
    [p.id, alice.id].sort(),
  );
  assert.equal(
    (await api("/admin/members/" + p.id, memberKey.token)).status,
    200,
  );
  const lookup = (await credentialStore(env).findKey(
    await digest(memberKey.token),
    now,
  ))!;
  const kp: Principal = {
    id: p.id,
    role: "owner",
    kind: "key",
    hash: await digest(memberKey.token),
    key_id: lookup.id,
    created_at: now,


  };
  const cached = new MemberService(env, kp);
  await query(
    "UPDATE api_keys SET revoked_at=1 WHERE id=?",
    "UPDATE api_keys SET revoked_at=1 WHERE id=$1",
    [memberKey.key.id],
  );
  await assert.rejects(cached.managedMember(alice.id), { code: "forbidden" });
  await assert.rejects(cached.members(""), { code: "forbidden" });
  progress("member-revocation-passed");
  const inviteKey = await svc.createKey(
    input({  }),
    "credentials-invite-key-original",
  );
  const invitation = await api(
    "/invitations",
    inviteKey.token,
    "POST",
    {},
    { "Idempotency-Key": "credentials-key-invite-original" },
  );
  assert.equal(invitation.status, 201);
  const invited = await invitation.json();
  assert.equal((await api("/invitations", inviteKey.token)).status, 200);
  assert.equal(
    (
      await api(
        "/invitations/" + invited.id + "/reveal",
        inviteKey.token,
        "POST",
        {},
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await api(
        "/invitations/" + invited.id + "/revoke",
        inviteKey.token,
        "POST",
        {},
      )
    ).status,
    200,
  );
  progress("invitation-passed");
  const aliceSvc = new CredentialService(env, alice.p);
  const ordinaryKey = await aliceSvc.createKey(create, "credentials-alice-ordinary");
  assert.equal((await api("/admin/site", ordinaryKey.token)).status, 403);
  const aliceKey = await aliceSvc.createKey(
    input({  }),
    "credentials-alice-own-key",
  );
  assert.equal(
    (await svc.keys("")).items.some((k) => k.id === aliceKey.key.id),
    false,
  );
  await assert.rejects(svc.revokeKey(aliceKey.key.id), {
    code: "revision_conflict",
  });
  const members = new MemberService(env, p);
  let a = await members.managedMember(alice.id);
  await members.updateMember(alice.id, a.revision, {
    role: "admin",
    status: "active",
  });
  const adminP = { ...alice.p, role: "admin" as const },
    adminSvc = new CredentialService(env, adminP),
    adminKey = await adminSvc.createKey(create, "credentials-admin-key");
  const adminLookup = (await credentialStore(env).findKey(
    await digest(adminKey.token),
    now,
  ))!;
  const adminSite = new SiteService(env, {
    ...adminP,
    kind: "key",
    hash: await digest(adminKey.token),
    key_id: adminLookup.id,


  });
  a = await members.managedMember(alice.id);
  await members.updateMember(alice.id, a.revision, {
    role: "member",
    status: "active",
  });
  await assert.rejects(adminSite.site(), { code: "forbidden" });
  assert.equal((await api("/admin/site", adminKey.token)).status, 403);
  const remove = (id: string, identity = raw) => api("/api-keys/" + id, identity, "DELETE");
  assert.equal((await remove(key.key.id)).status, 409);
  await svc.revokeKey(key.key.id);
  await svc.revokeKey(key.key.id);
  assert.equal((await api("/admin/site", key.token)).status, 401);
  await assert.rejects(svc.createKey(create, command), {
    code: "idempotency_unavailable",
  });
  await query(
    "UPDATE api_keys SET expires_at=1 WHERE id=?",
    "UPDATE api_keys SET expires_at=1 WHERE id=$1",
    [readKey.key.id],
  );
  assert.equal((await api("/admin/members", readKey.token)).status, 401);
  assert.equal((await remove(key.key.id, aliceKey.token)).status, 403);
  await assert.rejects(aliceSvc.deleteKey(key.key.id), { code: "revision_conflict" });
  assert.equal((await remove(key.key.id)).status, 200);
  assert.equal((await remove(readKey.key.id)).status, 200);
  assert.equal((await svc.keys("")).items.some(k => k.id === key.key.id || k.id === readKey.key.id), false);
  await assert.rejects(svc.createKey(create, command), { code: "idempotency_unavailable" });
  await query(
    "UPDATE sessions SET created_at=? WHERE token_hash=?",
    "UPDATE sessions SET created_at=$1 WHERE token_hash=$2",
    [now - 601, p.hash],
  );
  await assert.rejects(svc.createKey(create, "credentials-stale-session"), {
    code: "reauthentication_required",
  });
  // Restore only this synthetic session to check per-member capacity admission.
  await query(
    "UPDATE sessions SET created_at=? WHERE token_hash=?",
    "UPDATE sessions SET created_at=$1 WHERE token_hash=$2",
    [now, p.hash],
  );
  await assert.rejects(
    svc.createKey(input({ expires_in_days: 365 }), "credentials-expiry-policy"),
    { code: "invalid_input" },
  );
  progress("revocation-passed");
  const active = (await svc.keys("")).items.filter(
    (k) => !k.revoked_at && (k.expires_at === null || k.expires_at > now),
  ).length;
  const capacityRows = Array.from({ length: 20 - active }, () => ({
    id: crypto.randomUUID(),
    hash: crypto.randomUUID().replaceAll("-", "").repeat(2),
  }));
  await query(
    "INSERT INTO api_keys(id,member_id,name,token_hash,created_at,expires_at) SELECT json_extract(value,'$.id'),?,'Capacity fixture',json_extract(value,'$.hash'),?,? FROM json_each(?)",
    "INSERT INTO api_keys(id,member_id,name,token_hash,created_at,expires_at) SELECT x.id,$1,'Capacity fixture',x.hash,$2,$3 FROM jsonb_to_recordset($4::jsonb) x(id TEXT,hash TEXT)",
    [p.id, now, now + 86400, JSON.stringify(capacityRows)],
  );
  await assert.rejects(svc.createKey(create, "credentials-over-capacity"), {
    code: "revision_conflict",
  });
  progress("capacity-passed");
  await auth.logout(raw);
  await assert.rejects(svc.keys(""));
}
