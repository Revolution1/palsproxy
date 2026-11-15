import { SubscriptionLinksService } from "../../src/services/subscription-links.ts";
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import {
  sourceCreateSchema,
  subscriptionInputSchema,
  sourceSharingProposalSchema,
  keyCreateSchema,
} from "@palsproxy/contracts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { SourceService } from "../../src/services/sources.ts";
import { SourceSharingService } from "../../src/services/source-sharing.ts";
import { SubscriptionService } from "../../src/services/subscriptions.ts";
import { CredentialService } from "../../src/services/credentials.ts";
import type { Principal } from "../../src/services/principal.ts";
export async function subscriptionLinksContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const f = await identityDatabase(t, provider),
    { env } = f;
  env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  await initialize(
    instanceStore(env),
    {
      siteName: "Subscriptions",
      ownerName: "Owner",
      ownerEmail: "subscription@example.invalid",
    },
    "subscription-instance-setup",
  );
  const auth = await AuthService.create(env),
    token = await auth.bootstrap(
      "subscription@example.invalid",
      "subscription-long-password",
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
  const now = Math.floor(Date.now() / 1000),
    invitation = crypto.randomUUID(),
    invitationHash = await digest(invitation);
  await f.invite(invitation, invitationHash, p.id, now);
  const aid = await authStore(env).bindGithub(
      {
        state_hash: "state",
        verifier_hash: "verifier",
        invitation_hash: invitationHash,
        bootstrap_member_id: null,
        policy_epoch: auth.policy.github_epoch,
        expires_at: now + 60,
      },
      "subscription-alice",
      "subscription-alice@example.invalid",
      "Alice",
      now,
    ),
    hash = await digest("subscription-alice-session");
  await authStore(env).issue(
    hash,
    aid,
    "github",
    auth.policy.github_epoch,
    0,
    now,
  );
  const alice: Principal = {
    id: aid,
    role: "member",
    kind: "session",
    hash,
    created_at: now,
  };
  const source = await new SourceService(env, p).create(
    sourceCreateSchema.parse({
      name: "Shared Trojan",
      kind: "manual",
      nodes: [
        {
          name: "Trojan",
          protocol: "trojan",
          server: "synthetic.invalid",
          sni: "synthetic.invalid",
          port: 443,
          password: "synthetic-subscription",
        },
      ],
    }),
    "subscription-source-create",
  );
  const sharing = new SourceSharingService(env, p);
  async function share(visibility: "private" | "circle") {
    const preview = await sharing.preview(
      source.id,
      sourceSharingProposalSchema.parse({
        sharing: { visibility, groups: [], excluded_member_ids: [] },
        distribution: null,
      }),
    );
    await sharing.save(source.id, preview.revision, {
      ...preview.proposal,
      preview_token: preview.preview_token,
    });
  }
  await share("circle");
  const input = subscriptionInputSchema.parse({
    name: "Daily",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  });

  const svc = new SubscriptionService(env, alice),
    sub = await svc.create(input, "links-parent-create"),
    links = new SubscriptionLinksService(env, alice);
  const initial = await links.list(sub.id);
  assert.equal(initial.items.length, 1);
  assert.equal(initial.items[0].is_default, true);
  const first = await links.create(
    sub.id,
    1,
    { label: "Laptop" },
    "links-named-create",
  );
  assert.equal(first.revision, 2);
  assert.deepEqual(
    await links.create(sub.id, 1, { label: "Laptop" }, "links-named-create"),
    first,
  );
  const named = first.link.id,
    original = await links.secret(sub.id, named),
    defaultSecret = await links.secret(sub.id, "default");
  assert.notEqual(original.token, defaultSecret.token);
  const metadata = await links.list(sub.id);
  assert.equal(metadata.items.length, 2);
  assert(!JSON.stringify(metadata).includes(original.token));
  await links.rename(sub.id, named, 2, { label: "Personal laptop" });
  await assert.rejects(links.status(sub.id, named, 2, "paused"), {
    code: "revision_conflict",
  });
  await links.status(sub.id, named, 3, "paused");
  assert.equal((await links.secret(sub.id, named)).status, "paused");
  assert.equal((await links.secret(sub.id, "default")).status, "active");
  await links.rotate(sub.id, named, 4);
  assert.notEqual((await links.secret(sub.id, named)).token, original.token);
  assert.equal(
    (await links.secret(sub.id, "default")).token,
    defaultSecret.token,
  );
  await links.status(sub.id, named, 5, "active");
  await links.rename(sub.id, "default", 6, { label: "Default renamed" });
  await links.status(sub.id, "default", 7, "paused");
  assert.equal((await links.secret(sub.id, "default")).status, "paused");
  await links.rotate(sub.id, "default", 8);
  assert.notEqual(
    (await links.secret(sub.id, "default")).token,
    defaultSecret.token,
  );
  await svc.status(sub.id, 9, "paused");
  assert.equal((await links.secret(sub.id, named)).status, "paused");
  await assert.rejects(
    new SubscriptionLinksService(env, p).secret(sub.id, named),
  );
  const credentials = new CredentialService(env, alice),
    ki = keyCreateSchema.parse({
      name: "Links",
      scopes: ["subscriptions:read", "subscriptions:links"],
      resource_policy: {
        subscriptions: { existing_ids: [sub.id], allow_create: false },
        sources: { existing_ids: [], allow_create: false },
        groups: { existing_ids: [], allow_create: false },
        members: { existing_ids: [] },
      },
      expires_in_days: 1,
    });
  const key = await credentials.createKey(ki, "links-key-create");
  const kp: Principal = {
    ...alice,
    kind: "key",
    key_id: key.key.id,
    hash: await digest(key.token),
    scopes: ki.scopes,
    policy: ki.resource_policy,
  };
  const keyed = new SubscriptionLinksService(env, kp);
  assert.equal((await keyed.list(sub.id)).items.length, 2);
  const keyLink = await keyed.create(
    sub.id,
    10,
    { label: "Key-created" },
    "links-keyed-create",
  );
  assert(keyLink.link.id);
  const verify = keyed.repo.verifySecret.bind(keyed.repo);
  keyed.repo.verifySecret = async (...args) => {
    await credentials.revokeKey(key.key.id);
    return verify(...args);
  };
  await assert.rejects(keyed.secret(sub.id, named));
  await assert.rejects(
    keyed.create(sub.id, 10, { label: "Key-created" }, "links-keyed-create"),
  );
  await svc.remove(sub.id, 11);
  await assert.rejects(
    links.create(sub.id, 1, { label: "Laptop" }, "links-named-create"),
  );
}
