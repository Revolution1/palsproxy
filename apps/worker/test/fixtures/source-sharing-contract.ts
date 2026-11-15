import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import {
  sourceCreateSchema,
  sourceSharingProposalSchema,
  keyCreateSchema,
} from "@palsproxy/contracts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { SourceService } from "../../src/services/sources.ts";
import { SourceSharingService } from "../../src/services/source-sharing.ts";
import { DistributionService } from "../../src/services/distribution.ts";
import { CircleService } from "../../src/services/circle.ts";
import { CredentialService } from "../../src/services/credentials.ts";
import type { Principal } from "../../src/services/principal.ts";
export async function sourceSharingContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const f = await identityDatabase(t, provider),
    { env } = f;
  env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  await initialize(
    instanceStore(env),
    {
      siteName: "Sharing",
      ownerName: "Owner",
      ownerEmail: "sharing@example.invalid",
    },
    "sharing-instance-setup",
  );
  const auth = await AuthService.create(env),
    token = await auth.bootstrap(
      "sharing@example.invalid",
      "sharing-long-password",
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
  const aliceId = await authStore(env).bindGithub(
    {
      state_hash: "state",
      verifier_hash: "verifier",
      invitation_hash: invitationHash,
      bootstrap_member_id: null,
      policy_epoch: auth.policy.github_epoch,
      expires_at: now + 60,
    },
    "sharing-alice",
    "sharing-alice@example.invalid",
    "Alice",
    now,
  );
  const aliceHash = await digest("sharing-alice-session");
  await authStore(env).issue(
    aliceHash,
    aliceId,
    "github",
    auth.policy.github_epoch,
    0,
    now,
  );
  const alice: Principal = {
    id: aliceId,
    role: "member",
    kind: "session",
    hash: aliceHash,
    created_at: now,
  };
  const input = sourceCreateSchema.parse({
    name: "Owner private",
    kind: "manual",
    nodes: [
      {
        name: "Trojan",
        protocol: "trojan",
        server: "shared.invalid",
        sni: "shared.invalid",
        port: 443,
        password: "synthetic-sharing",
      },
    ],
  });
  const sources = new SourceService(env, p),
    aliceSources = new SourceService(env, alice),
    source = await sources.create(input, "sharing-source-owner"),
    copy = await aliceSources.create(
      { ...input, name: "Alice private" },
      "sharing-source-alice",
    );
  const sharing = new SourceSharingService(env, p),
    policies = new DistributionService(env, p),
    alicePolicies = new DistributionService(env, alice);
  const ag = await alicePolicies.get(copy.id);
  await alicePolicies.set(copy.id, ag.revision, {
    enabled: true,
    max_unique_ips: 2,
    window_seconds: 7200,
  });
  const own = await policies.get(source.id);
  assert.equal(own.effective_policy.max_unique_ips, 2);
  assert.equal(own.sources.length, 1);
  assert(!JSON.stringify(own).includes("Alice private"));
  await assert.rejects(
    new SourceSharingService(env, alice).preview(
      source.id,
      sourceSharingProposalSchema.parse({
        sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
        distribution: null,
      }),
    ),
  );
  const proposal = sourceSharingProposalSchema.parse({
    sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
    distribution: {
      revision: own.revision,
      policy: { enabled: true, max_unique_ips: 7, window_seconds: 3600 },
    },
  });
  const old = await sharing.inspect(source.id, proposal);
  assert.equal(old.preview.added_count, 1);
  assert.equal(old.preview.policy_status!.effective_policy.max_unique_ips, 2);
  assert.equal(old.preview.policy_status!.sources.length, 1);
  const ag2 = await alicePolicies.get(copy.id);
  await alicePolicies.set(copy.id, ag2.revision, {
    enabled: true,
    max_unique_ips: 1,
    window_seconds: 7200,
  });
  await assert.rejects(
    sharing.save(source.id, old.preview.revision, {
      ...old.preview.proposal,
      preview_token: old.preview.preview_token,
    }),
  );
  await assert.rejects(
    sharing.repo.save(
      p,
      old.snapshot,
      old.preview.proposal,
      old.group,
      old.accountGroups!,
      old.accountRevision,
    ),
  );
  assert.equal((await sources.get(source.id)).sharing.visibility, "private");
  assert.equal((await policies.get(source.id)).revision, own.revision);
  const fresh = await sharing.preview(source.id, proposal);
  await sharing.save(source.id, fresh.revision, {
    ...fresh.proposal,
    preview_token: fresh.preview_token,
  });
  assert.equal((await aliceSources.get(source.id)).id, source.id);
  assert.equal((await policies.get(source.id)).max_unique_ips, 7);
  const circle = new CircleService(env, p),
    group = await circle.createGroup("Friends", "sharing-group-create");
  await circle.setGroupMembers(group.id, group.revision, [aliceId]);
  const updated = (await circle.groups("")).items.find(
    (g) => g.id === group.id,
  )!;
  const grouped = await sharing.preview(
    source.id,
    sourceSharingProposalSchema.parse({
      sharing: {
        visibility: "groups",
        groups: [
          { id: group.id, revision: updated.revision, member_ids: [aliceId] },
        ],
        excluded_member_ids: [],
      },
      distribution: null,
    }),
  );
  await sharing.save(source.id, grouped.revision, {
    ...grouped.proposal,
    preview_token: grouped.preview_token,
  });
  assert.equal((await aliceSources.get(source.id)).id, source.id);
  const stale = await sharing.inspect(source.id, grouped.proposal);
  await circle.setGroupMembers(group.id, updated.revision, []);
  await assert.rejects(
    sharing.repo.save(
      p,
      stale.snapshot,
      stale.preview.proposal,
      stale.group,
      [],
      null,
    ),
  );
  await assert.rejects(aliceSources.get(source.id));
  const credentials = new CredentialService(env, p),
    keyInput = keyCreateSchema.parse({
      name: "Share only",
      scopes: ["sources:share"],
      resource_policy: {
        sources: { existing_ids: [source.id], allow_create: false },
        groups: { existing_ids: [], allow_create: false },
        members: { existing_ids: [] },
      },
      expires_in_days: 1,
    });
  const key = await credentials.createKey(keyInput, "sharing-only-key-create"),
    kp: Principal = {
      ...p,
      kind: "key",
      key_id: key.key.id,
      hash: await digest(key.token),
      scopes: keyInput.scopes,
      policy: keyInput.resource_policy,
    },
    ks = new SourceSharingService(env, kp);
  const privateProposal = sourceSharingProposalSchema.parse({
    sharing: { visibility: "private", groups: [], excluded_member_ids: [] },
    distribution: null,
  });
  const keyPreview = await ks.preview(source.id, privateProposal);
  await ks.save(source.id, keyPreview.revision, {
    ...keyPreview.proposal,
    preview_token: keyPreview.preview_token,
  });
  const deniedPolicy = await policies.get(source.id);
  await assert.rejects(
    ks.preview(source.id, {
      ...privateProposal,
      distribution: {
        revision: deniedPolicy.revision,
        policy: { enabled: false, max_unique_ips: 9, window_seconds: 3600 },
      },
    }),
  );
  const beforeRevoke = await ks.preview(source.id, privateProposal);
  await credentials.revokeKey(key.key.id);
  await assert.rejects(
    ks.save(source.id, beforeRevoke.revision, {
      ...beforeRevoke.proposal,
      preview_token: beforeRevoke.preview_token,
    }),
  );
}
