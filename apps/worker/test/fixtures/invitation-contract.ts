import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { InvitationService } from "../../src/services/invitations.ts";
import { AccessPolicyService } from "../../src/services/access-policy.ts";
import type { Principal } from "../../src/services/principal.ts";
import app from "../../src/index.ts";
export async function invitationContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const f = await identityDatabase(t, provider);
  f.env.POSTGRES_FEATURE_SET = "identity-preview";
  f.env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  await initialize(
    instanceStore(f.env),
    {
      siteName: "Invitation parity",
      ownerName: "Owner",
      ownerEmail: "invite-owner@example.invalid",
    },
    "invitation-setup-original",
  );
  const auth = await AuthService.create(f.env),
    token = await auth.bootstrap(
      "invite-owner@example.invalid",
      "invitation-long-password",
      f.env.SETUP_SECRET!,
    ),
    owner = (await auth.session(token))!;
  const p: Principal = {
      id: owner.id,
      role: "owner",
      kind: "session",
      hash: await digest(token),
      created_at: owner.created_at,
    },
    svc = new InvitationService(f.env, p),
    origin = f.env.APP_ORIGIN!;
  const results = await Promise.all([
    svc.invitation(
      "member@example.invalid",
      origin,
      "invite-concurrent-original",
    ),
    svc.invitation(
      "member@example.invalid",
      origin,
      "invite-concurrent-original",
    ),
  ]);
  assert.equal(results[0].id, results[1].id);
  assert.ok(
    results[0].url === results[1].url,
    "Concurrent retries must return the same protected link",
  );
  assert.ok((await svc.revealInvitation(results[0].id)).url === results[0].url);
  const list = await svc.invitations("");
  assert.equal(list.items.length, 1);
  assert.equal((await svc.invitations("", { q: "MEMBER@", status: "active" })).items.length, 1);
  assert.equal((await svc.invitations("", { q: "%" })).items.length, 0);
  assert.equal((await svc.invitations("", { status: "revoked" })).items.length, 0);
  assert.ok(
    !JSON.stringify(list).includes("invite="),
    "List never contains the bearer link",
  );
  const row = f.env.PG
    ? await f.env.PG.read((tx) =>
        tx.first<{ response_sealed: string; response_json: string | null }>(
          "SELECT response_sealed,response_json FROM operation_receipts LIMIT 1",
        ),
      )
    : await f.env
        .DB!.prepare(
          "SELECT response_sealed,response_json FROM operation_receipts LIMIT 1",
        )
        .first<{ response_sealed: string; response_json: string | null }>();
  assert.ok(row?.response_sealed.startsWith("v1."));
  assert.equal(row?.response_json, null);
  await assert.rejects(
    svc.invitation(
      "different@example.invalid",
      origin,
      "invite-concurrent-original",
    ),
    { code: "idempotency_conflict" },
  );
  const raw = new URL(results[0].url).hash.split("invite=")[1];
  assert.equal((await auth.inspectInvitation(raw)).status, "valid");
  const now = Math.floor(Date.now() / 1000),
    oauth = {
      state_hash: "x",
      verifier_hash: "y",
      invitation_hash: await digest(raw),
      bootstrap_member_id: null,
      policy_epoch: auth.policy.github_epoch,
      expires_at: now + 60,
    };
  const memberId = await authStore(f.env).bindGithub(
    oauth,
    "invited-member",
    "member@example.invalid",
    "Member",
    now,
  );
  assert.equal((await auth.inspectInvitation(raw)).status, "consumed");
  await assert.rejects(svc.revealInvitation(results[0].id), {
    code: "idempotency_unavailable",
  });
  await assert.rejects(
    svc.invitation(
      "member@example.invalid",
      origin,
      "invite-concurrent-original",
    ),
    { code: "idempotency_unavailable" },
  );
  const memberToken = "c".repeat(64);
  await authStore(f.env).issue(
    await digest(memberToken),
    memberId,
    "github",
    auth.policy.github_epoch,
    0,
    now,
  );
  const mp: Principal = {
    id: memberId,
    role: "member",
    kind: "session",
    hash: await digest(memberToken),
    created_at: now,
  };
  await assert.rejects(
    new InvitationService(f.env, mp).invitation(
      undefined,
      origin,
      "member-blocked-original",
    ),
    { code: "forbidden" },
  );
  const policy = new AccessPolicyService(f.env, p),
    config = await policy.read(),
    { revision, member_count, environment, ...input } = config;
  await policy.update(revision, { ...input, member_invitations: true });
  const memberInvite = await new InvitationService(f.env, mp).invitation(
    undefined,
    origin,
    "member-allowed-original",
  );
  await assert.rejects(
    new InvitationService(f.env, p).revealInvitation(memberInvite.id),
    { code: "idempotency_unavailable" },
  );
  await policy.update(revision + 1, { ...input, member_invitations: false });
  await assert.rejects(
    new InvitationService(f.env, mp).revealInvitation(memberInvite.id),
    { code: "forbidden" },
  );
  const revoked = await svc.invitation(
    undefined,
    origin,
    "invite-revoke-original",
  );
  await svc.revokeInvitation(revoked.id);
  await svc.revokeInvitation(revoked.id);
  await assert.rejects(svc.revealInvitation(revoked.id), {
    code: "idempotency_unavailable",
  });
  const headers = {
    Cookie: "__Host-palsproxy_session=" + token,
    Origin: origin,
    "Idempotency-Key": "invite-http-original",
  };
  let r = await app.request(
    origin + "/api/v1/invitations",
    {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    },
    f.env,
  );
  assert.equal(r.status, 201);
  r = await app.request(origin + "/api/v1/me/access", { headers }, f.env);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).can_invite, true);
  // The global request budget is authoritative for both read and write API attempts.
  if (f.env.PG)
    await f.env.PG.transaction(async (tx) => {
      await tx.query("UPDATE usage_policy SET daily_requests=1 WHERE id=1");
      await tx.query("DELETE FROM usage_daily WHERE metric='requests'");
    });
  else
    await f.env.DB!.batch([
      f.env.DB!.prepare("UPDATE usage_policy SET daily_requests=1 WHERE id=1"),
      f.env.DB!.prepare("DELETE FROM usage_daily WHERE metric='requests'"),
    ]);
  r = await app.request(origin + "/api/v1/invitations", { headers }, f.env);
  assert.equal(r.status, 200);
  r = await app.request(origin + "/api/v1/invitations", { headers }, f.env);
  assert.equal(r.status, 429);
  await auth.logout(token);
  await assert.rejects(svc.invitations(""), { code: "forbidden" });
  t.diagnostic(
    "Invitation creation/recovery, consumption, revocation, policy changes, ciphertext and request admission passed.",
  );
}
