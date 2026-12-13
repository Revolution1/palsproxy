import { SubscriptionDownload } from "../../src/services/subscription-download.ts";
import { SubscriptionService } from "../../src/services/subscriptions.ts";
import { SourceService } from "../../src/services/sources.ts";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { encode } from "fast-png";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { MemberService } from "../../src/services/members.ts";
import type { Principal } from "../../src/services/principal.ts";
import app from "../../src/index.ts";
export async function memberContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const f = await identityDatabase(t, provider);
  f.env.POSTGRES_FEATURE_SET = "identity-preview";
  await initialize(
    instanceStore(f.env),
    {
      siteName: "Members parity",
      ownerName: "Owner",
      ownerEmail: "members-owner@example.invalid",
    },
    "members-setup-original",
  );
  const auth = await AuthService.create(f.env),
    token = await auth.bootstrap(
      "members-owner@example.invalid",
      "members-contract-long-password",
      f.env.SETUP_SECRET!,
    ),
    owner = (await auth.session(token))!,
    now = Math.floor(Date.now() / 1000);
  const p: Principal = {
      id: owner.id,
      role: "owner",
      kind: "session",
      hash: await digest(token),
      created_at: owner.created_at,
    },
    svc = new MemberService(f.env, p);
  async function join(id: string) {
    const hash = await digest("invite-" + id);
    await f.invite("invite-" + id, hash, p.id, now);
    const member = await authStore(f.env).bindGithub(
      {
        state_hash: "state",
        verifier_hash: "verifier",
        invitation_hash: hash,
        bootstrap_member_id: null,
        policy_epoch: auth.policy.github_epoch,
        expires_at: now + 60,
      },
      id,
      id + "@example.invalid",
      id,
      now,
    );
    const raw = (id === "alice" ? "a" : "b").repeat(64);
    await authStore(f.env).issue(
      await digest(raw),
      member,
      "github",
      auth.policy.github_epoch,
      0,
      now,
    );
    return {
      id: member,
      token: raw,
      p: {
        id: member,
        role: "member",
        kind: "session",
        hash: await digest(raw),
        created_at: now,
      } as Principal,
    };
  }
  const alice = await join("alice"),
    bob = await join("bob"),
    memberSvc = new MemberService(f.env, alice.p);
  await assert.rejects(memberSvc.members(""), { code: "forbidden" });
  await assert.rejects(memberSvc.managedMember(p.id), { code: "forbidden" });
  const list = await svc.members("");
  assert.equal(list.items.length, 3);
  assert.ok(
    list.items.every((m) => !("password_hash" in m) && !("token_hash" in m)),
  );
  assert.equal(
    (await svc.members("", { q: "ALICE", role: "member", status: "active" }))
      .items[0].id,
    alice.id,
  );
  let a = await svc.managedMember(alice.id);
  assert.equal(a.active_sessions, 1);
  assert.equal(a.active_keys, 0);
  assert.equal((await svc.managedMember(p.id)).last_active_owner, true);
  const ownerDetail = await svc.managedMember(p.id);
  await assert.rejects(
    svc.updateMember(p.id, ownerDetail.revision, {
      role: "owner",
      status: "suspended",
    }),
    { code: "revision_conflict" },
  );
  const png = encode({
    width: 1,
    height: 1,
    channels: 4,
    depth: 8,
    data: new Uint8Array([255, 0, 0, 255]),
  });
  const base64 = Buffer.from(png).toString("base64");
  await memberSvc.profile("Alice updated", "Private profile biography", base64);
  const session = (await auth.session(alice.token))!;
  assert.equal(session.display_name, "Alice updated");
  const hash = (await authStore(f.env).githubMember("alice"))!.avatar_hash!;
  assert.match(hash, /^[a-f0-9]{64}$/);
  await assert.rejects(memberSvc.avatar(p.id, hash), { code: "not_found" });
  assert.ok(
    (await new MemberService(f.env, bob.p).avatar(alice.id, hash)).length > 0,
  );
  await assert.rejects(memberSvc.profile("Bad", "x", "invalid"), {
    code: "invalid_avatar",
  });
  assert.equal(
    (await authStore(f.env).githubMember("alice"))!.avatar_hash,
    hash,
  );
  a = await svc.managedMember(alice.id);
  await svc.updateMember(alice.id, a.revision, {
    role: "admin",
    status: "active",
  });
  await assert.rejects(memberSvc.profile("Stale role cache"), {
    code: provider === "d1" ? "revision_conflict" : "forbidden",
  });
  const adminP = { ...alice.p, role: "admin" as const },
    adminSvc = new MemberService(f.env, adminP);
  await assert.rejects(
    adminSvc.updateMember(bob.id, (await svc.managedMember(bob.id)).revision, {
      role: "admin",
      status: "active",
    }),
    { code: "forbidden" },
  );
  const groupId = crypto.randomUUID(),
    keyId = crypto.randomUUID(),
    keyHash = await digest("synthetic-unexposed-key");
  if (f.env.PG)
    await f.env.PG.transaction(async (tx) => {
      await tx.query(
        "INSERT INTO member_groups(id,name,created_by,created_at) VALUES($1,'Member filter',$2,$3)",
        [groupId, p.id, new Date().toISOString()],
      );
      await tx.query(
        "INSERT INTO member_group_members(group_id,member_id) VALUES($1,$2)",
        [groupId, bob.id],
      );
      await tx.query(
        "INSERT INTO api_keys(id,member_id,name,token_hash,created_at,expires_at) VALUES($1,$2,'Synthetic statistics key',$3,$4,$5)",
        [keyId, bob.id, keyHash, now, now + 86400],
      );
    });
  else
    await f.env.DB!.batch([
      f.env
        .DB!.prepare(
          "INSERT INTO member_groups(id,name,created_by,created_at) VALUES(?,'Member filter',?,?)",
        )
        .bind(groupId, p.id, new Date().toISOString()),
      f.env
        .DB!.prepare(
          "INSERT INTO member_group_members(group_id,member_id) VALUES(?,?)",
        )
        .bind(groupId, bob.id),
      f.env
        .DB!.prepare(
          "INSERT INTO api_keys(id,member_id,name,token_hash,created_at,expires_at) VALUES(?,?,'Synthetic statistics key',?,?,?)",
        )
        .bind(keyId, bob.id, keyHash, now, now + 86400),
    ]);
  assert.equal(
    (await svc.members("", { group_id: groupId })).items[0].id,
    bob.id,
  );
  assert.equal((await svc.managedMember(bob.id)).active_keys, 1);
  f.env.DATA_ENCRYPTION_KEY = "b".repeat(64);
  const source = await new SourceService(f.env, bob.p).create(
    {
      name: "Retained after suspension",
      kind: "manual",
      sharing: { visibility: "private", groups: [], excluded_member_ids: [] },
      record: {
        monthly_cost: null,
        monthly_traffic_gb: null,
        currency: "USD",
        notes: "",
      },
      nodes: [
        {
          name: "Synthetic",
          protocol: "trojan",
          server: "fixture.invalid",
          sni: "fixture.invalid",
          port: 443,
          password: "synthetic-only",
          udp: true,
          alpn: [],
          network: "tcp",
          security: "tls",
        },
      ],
    },
    "member-contract-source",
  );
  const subscriptions = new SubscriptionService(f.env, bob.p);
  const subscription = await subscriptions.create(
    {
      name: "Retained subscription",
      inputs: [
        { source_id: source.id, required: false, selector: { mode: "all" } },
      ],
    },
    "member-contract-subscription",
  );
  const credential = await subscriptions.link(subscription.id);
  const download = new SubscriptionDownload(f.env);
  assert.equal((await download.resolve(credential.token)).p.id, bob.id);
  const b = await svc.managedMember(bob.id);
  const results = await Promise.allSettled([
    svc.updateMember(bob.id, b.revision, {
      role: "member",
      status: "suspended",
    }),
    svc.updateMember(bob.id, b.revision, { role: "member", status: "active" }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    (results.find((r) => r.status === "rejected") as PromiseRejectedResult)
      .reason.code,
    "revision_conflict",
  );
  let target = await svc.managedMember(bob.id);
  if (target.status !== "suspended") {
    await svc.updateMember(bob.id, target.revision, {
      role: "member",
      status: "suspended",
    });
    target = await svc.managedMember(bob.id);
  }
  assert.equal(await auth.session(bob.token), null);
  await svc.updateMember(bob.id, target.revision, {
    role: "member",
    status: "active",
  });
  assert.equal(
    await auth.session(bob.token),
    null,
    "Reactivation never revives revoked sessions",
  );
  await assert.rejects(() => download.resolve(credential.token), {
    code: "not_found",
  });
  const rawRestored = await auth.issue(bob.id, "github", 0);
  const restored = new SubscriptionService(f.env, {
    ...bob.p,
    hash: await digest(rawRestored),
  });
  const kept = await restored.get(subscription.id);
  assert.equal(kept.default_link_requires_reset, true);
  assert.equal(kept.status, "active");
  await restored.rotate(subscription.id, kept.revision);
  assert.equal(
    (await download.resolve((await restored.link(subscription.id)).token)).p.id,
    bob.id,
  );
  await assert.rejects(() => download.resolve(credential.token), {
    code: "not_found",
  });
  const revokedKey = f.env.PG
    ? await f.env.PG.read((tx) =>
        tx.first<{ revoked: boolean }>(
          "SELECT revoked_at IS NOT NULL AS revoked FROM api_keys WHERE id=$1",
          [keyId],
        ),
      )
    : await f.env
        .DB!.prepare(
          "SELECT revoked_at IS NOT NULL AS revoked FROM api_keys WHERE id=?",
        )
        .bind(keyId)
        .first<{ revoked: number }>();
  assert.ok(revokedKey?.revoked, "Reactivation must not revive old keys");
  const headers = {
    Cookie: "__Host-palsproxy_session=" + token,
    Origin: f.env.APP_ORIGIN!,
  };
  let response = await app.request(
    f.env.APP_ORIGIN + "/api/v1/admin/members/" + alice.id,
    { headers },
    f.env,
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).email, "alice@example.invalid");
  response = await app.request(
    f.env.APP_ORIGIN + "/api/v1/members/" + alice.id + "/avatar/" + hash,
    { headers },
    f.env,
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/png");
  await adminSvc.profile("Alice updated", "", null);
  await assert.rejects(adminSvc.avatar(alice.id, hash), { code: "not_found" });
  // Both backends permit another owner. Competing self-demotions retain an owner.
  const beforeOwner = await svc.managedMember(alice.id);
  await svc.updateMember(alice.id, beforeOwner.revision, {
    role: "owner",
    status: "active",
  });
  const aliceOwner = { ...alice.p, role: "owner" as const };
  assert.equal((await svc.managedMember(p.id)).last_active_owner, false);
  const ownA = await svc.managedMember(p.id),
    ownB = await svc.managedMember(alice.id);
  const ownerRace = await Promise.allSettled([
    f.scoped((e) =>
      new MemberService(e, p).updateMember(p.id, ownA.revision, {
        role: "admin",
        status: "active",
      }),
    ),
    f.scoped((e) =>
      new MemberService(e, aliceOwner).updateMember(alice.id, ownB.revision, {
        role: "admin",
        status: "active",
      }),
    ),
  ]);
  assert.equal(ownerRace.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    (ownerRace.find((r) => r.status === "rejected") as PromiseRejectedResult)
      .reason.code,
    "revision_conflict",
  );
  const currentA = (await auth.session(token))!,
    survivor = currentA.role === "owner" ? p : aliceOwner,
    demoted = currentA.role === "owner" ? alice.id : p.id;
  const survivorService = new MemberService(f.env, survivor),
    demotedRow = await survivorService.managedMember(demoted);
  await survivorService.updateMember(demoted, demotedRow.revision, {
    role: "owner",
    status: "active",
  });
  const restoredAlice = await svc.managedMember(alice.id);
  await svc.updateMember(alice.id, restoredAlice.revision, {
    role: "admin",
    status: "active",
  });
  assert.equal((await svc.managedMember(p.id)).last_active_owner, true);
  await auth.logout(token);
  await assert.rejects(svc.members(""), { code: "forbidden" });
  t.diagnostic(
    "Managed member privacy/filters, owner protection, role changes, suspension recovery, avatars and revision race passed.",
  );
}
