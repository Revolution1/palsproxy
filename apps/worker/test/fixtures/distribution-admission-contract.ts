import { DistributionAdmission } from "../../src/services/distribution-admission.ts";
import { DistributionService } from "../../src/services/distribution.ts";
import { SubscriptionDownload } from "../../src/services/subscription-download.ts";
import { SourceReader } from "../../src/services/source-reader.ts";
import { SubscriptionLinksService } from "../../src/services/subscription-links.ts";
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import {
  sourceCreateSchema,
  subscriptionInputSchema,
  sourceSharingProposalSchema,
} from "@palsproxy/contracts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { SourceService } from "../../src/services/sources.ts";
import { SourceSharingService } from "../../src/services/source-sharing.ts";
import { SubscriptionService } from "../../src/services/subscriptions.ts";
import type { Principal } from "../../src/services/principal.ts";
export async function distributionAdmissionContract(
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

  const other = await new SourceService(env, alice).create(
    sourceCreateSchema.parse({
      name: "Same upstream",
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
    "admission-same-upstream",
  );
  const policies = new DistributionService(env, p),
    policy = await policies.get(source.id);
  await policies.set(source.id, policy.revision, {
    enabled: true,
    max_unique_ips: 2,
    window_seconds: 300,
  });
  const otherPolicies = new DistributionService(env, alice),
    otherPolicy = await otherPolicies.get(other.id);
  await otherPolicies.set(other.id, otherPolicy.revision, {
    enabled: false,
    max_unique_ips: 2,
    window_seconds: 300,
  });
  async function countIssues() {
    if (env.PG)
      return env.PG.transaction(async (tx) =>
        Number(
          (await tx.first<{ n: string }>(
            "SELECT count(*) AS n FROM source_ip_issues",
          ))!.n,
        ),
      );
    return Number(
      (await env
        .DB!.prepare("SELECT count(*) AS n FROM source_ip_issues")
        .first<{ n: number }>())!.n,
    );
  }
  const svc = new SubscriptionService(env, alice),
    sub = await svc.create(
      {
        ...input,
        inputs: [
          ...input.inputs,
          { source_id: other.id, required: true, selector: { mode: "all" } },
        ],
      },
      "admission-parent-create",
    );
  const secret = await new SubscriptionLinksService(env, alice).secret(
      sub.id,
      "default",
    ),
    download = new SubscriptionDownload(env),
    resolved = await download.resolve(secret.token),
    admission = new DistributionAdmission(env);
  const a = await new SourceReader(env, alice).get(source.id),
    b = await new SourceReader(env, alice).get(other.id),
    candidates = [
      { id: a.id, revision: a.revision },
      { id: b.id, revision: b.revision },
    ];
  const first = await admission.reserve(
    resolved.p,
    candidates,
    "192.0.2.1",
    now,
  );
  assert.equal(first.accepted_ids.length, 2);
  assert.equal(first.guard.groups.length, 2);
  assert.equal(await countIssues(), 1);
  const attempts = await Promise.all([
    admission.reserve(resolved.p, candidates, "192.0.2.2", now),
    admission.reserve(resolved.p, candidates, "192.0.2.3", now),
  ]);
  assert.equal(attempts.filter((x) => x.accepted_ids.length === 2).length, 1);
  assert.equal(await countIssues(), 2);
  assert.equal(
    (
      await admission.reserve(
        resolved.p,
        candidates,
        "::ffff:192.0.2.1",
        now + 1,
      )
    ).accepted_ids.length,
    2,
  );
  assert.equal(
    (await admission.reserve(resolved.p, candidates, undefined, now + 2))
      .omitted[0].reason,
    "ip_unavailable",
  );
  const denied = await admission.reserve(
    resolved.p,
    candidates,
    "192.0.2.4",
    now + 2,
  );
  assert.equal(denied.accepted_ids.length, 0);
  assert(denied.omitted.every((o) => o.reason === "ip_limit"));
  await share("private");
  await assert.rejects(
    admission.reserve(resolved.p, candidates, "192.0.2.5", now + 3),
  );
  assert.equal(await countIssues(), 2);
  await share("circle");
  const fresh = await new SourceReader(env, alice).get(source.id);
  const nextCandidates = [
    { id: fresh.id, revision: fresh.revision },
    candidates[1],
  ];
  assert.equal(
    (
      await admission.reserve(
        resolved.p,
        nextCandidates,
        "192.0.2.4",
        now + 302,
      )
    ).accepted_ids.length,
    2,
  );
  await svc.status(sub.id, 1, "paused");
  await assert.rejects(
    admission.reserve(resolved.p, nextCandidates, "192.0.2.4", now + 303),
  );
}
