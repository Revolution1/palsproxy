import { SourceGovernanceService } from "../../src/services/source-governance.ts";
import { SourceFetcher } from "../../src/adapters/source-fetch.ts";
import { SourceLifecycleService } from "../../src/services/source-lifecycle.ts";
import type { SourceLifecycleAction } from "@palsproxy/contracts";
import { SubscriptionGenerationHistory } from "../../src/services/subscription-generation-history.ts";
import { SubscriptionGenerationService } from "../../src/services/subscription-generation.ts";
import { readFile } from "node:fs/promises";
import { RecipeService } from "../../src/services/recipes.ts";
import { recipeBundleSchema } from "@palsproxy/contracts";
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
export async function sourceGovernanceContract(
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

  const recipes = new RecipeService(env, alice);
  const bundle = recipeBundleSchema.parse({
    sdk_version: "1",
    target: "clash-meta",
    payload: {
      kind: "template",
      format: "json",
      source: await readFile(
        new URL(
          "../../../../packages/subscriptions/examples/template.json",
          import.meta.url,
        ),
        "utf8",
      ),
    },
  });
  const asset = await recipes.create(
    { name: "Pinned", bundle },
    "delivery-asset-create",
  );
  const sub = await new SubscriptionService(env, alice).create(
    { ...input, template: { recipe_id: asset.id, version: 1 } },
    "generation-create",
  );
  const governance = new SourceGovernanceService(env, p);
  const lifecycle = new SourceLifecycleService(env, p);
  async function govern(
    id: string,
    owner: Principal,
    action: "quarantine" | "release",
  ) {
    const src = await new SourceService(env, owner).owned(id);
    await governance.update(id, src.revision, {
      action,
      reason: "Synthetic review",
    });
  }
  async function change(
    id: string,
    owner: Principal,
    action: SourceLifecycleAction,
  ) {
    const service = new SourceLifecycleService(env, owner),
      impact = await service.impact(id);
    await service.update(id, impact.revision, action, impact.impact_token);
  }
  const generation = new SubscriptionGenerationService(env);
  await generation.repo.initialize();
  const [claim] = await generation.repo.claim();
  assert(claim);
  await govern(source.id, p, "quarantine");
  assert.equal(await generation.execute(claim), false);
  const list = await governance.list({ attention: "quarantined" });
  assert.equal(list.items[0].id, source.id);
  assert.equal(list.items[0].governance?.state, "quarantined");
  assert.equal(
    (await new SourceService(env, p).owned(source.id)).governance?.state,
    "quarantined",
  );
  assert.equal(
    (await new SourceService(env, alice).get(source.id)).governance,
    undefined,
  );
  await assert.rejects(() => new SourceGovernanceService(env, alice).list({}), {
    code: "forbidden",
  });
  await assert.rejects(
    () => change(source.id, p, "resume_distribution"),
    (e) =>
      String(e).includes("source_quarantined") ||
      (e as { code?: string }).code === "source_quarantined",
  );
  await govern(source.id, p, "release");
  assert.equal(
    (await new SourceService(env, p).owned(source.id)).distribution_paused,
    true,
  );
  await change(source.id, p, "resume_distribution");
  assert.equal(
    (await new SourceService(env, p).owned(source.id)).governance?.state,
    "clear",
  );
  const url = await new SourceService(env, alice).create(
    sourceCreateSchema.parse({
      name: "Review URL",
      kind: "subscription_url",
      url: "https://review.invalid/sub",
    }),
    "governance-url-create",
  );
  await govern(url.id, alice, "quarantine");
  assert.equal(
    (await new SourceService(env, alice).owned(url.id)).remote?.sync?.state,
    "cancelled",
  );
  await govern(url.id, alice, "release");
  await assert.rejects(
    () => change(url.id, alice, "resume_distribution"),
    (e) =>
      String(e).includes("source_governance_review_required") ||
      (e as { code?: string }).code === "source_governance_review_required",
  );
  await change(url.id, alice, "resume_refresh");
  const fetcher = new SourceFetcher(
    env,
    async () =>
      new Response(
        "trojan://review-secret@review-node.invalid:443?security=tls#Reviewed",
      ),
  );
  const service = new SourceService(env, alice, fetcher);
  await service.refresh(url.id, (await service.owned(url.id)).revision);
  await change(url.id, alice, "resume_distribution");
  assert.equal((await service.owned(url.id)).governance?.state, "clear");
  assert.equal(
    (await governance.list({ q: "Review URL", state: "clear" })).items.length,
    1,
  );
  assert.equal(
    (await governance.list({ attention: "quarantined" })).items.length,
    0,
  );
}
