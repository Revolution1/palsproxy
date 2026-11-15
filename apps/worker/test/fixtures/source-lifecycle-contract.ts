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
export async function sourceLifecycleContract(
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
  const lifecycle = new SourceLifecycleService(env, p);
  const impact = await lifecycle.impact(source.id);
  assert.equal(impact.other_subscriptions, 1);
  assert.deepEqual(impact.own_subscriptions, []);
  assert(!JSON.stringify(impact).includes(sub.id));
  await new SubscriptionService(env, alice).create(
    { ...input, name: "Second" },
    "lifecycle-second-sub",
  );
  await assert.rejects(
    () =>
      lifecycle.update(
        source.id,
        impact.revision,
        "archive",
        impact.impact_token,
      ),
    { code: "source_impact_changed" },
  );
  async function change(id: string, action: SourceLifecycleAction) {
    const before = await lifecycle.impact(id);
    await lifecycle.update(id, before.revision, action, before.impact_token);
  }
  await change(source.id, "pause_distribution");
  assert.equal(
    (await new SourceService(env, p).owned(source.id)).distribution_paused,
    true,
  );
  await change(source.id, "resume_distribution");
  await change(source.id, "archive");
  assert.equal(
    (await new SourceService(env, p).owned(source.id)).status,
    "archived",
  );
  await change(source.id, "restore");
  await assert.rejects(
    () => new SourceLifecycleService(env, alice).impact(source.id),
    { code: "forbidden" },
  );
  const old = await lifecycle.inspect(source.id, true);
  await new SubscriptionService(env, alice).create(
    { ...input, name: "Third" },
    "lifecycle-third-sub",
  );
  await assert.rejects(() =>
    lifecycle.repo.lifecycle(
      p,
      source.id,
      old.snapshot.revision,
      "archive",
      old.snapshot,
    ),
  );
  assert.equal(
    (await new SourceService(env, p).owned(source.id)).status,
    "active",
  );
  const url = await new SourceService(env, p).create(
    sourceCreateSchema.parse({
      name: "URL",
      kind: "subscription_url",
      url: "https://synthetic.invalid/sub",
      refresh_interval_seconds: 3600,
    }),
    "lifecycle-url-create",
  );
  assert.equal((await lifecycle.impact(url.id)).active_sync_jobs, 1);
  await change(url.id, "pause_refresh");
  assert.equal((await lifecycle.impact(url.id)).active_sync_jobs, 0);
  assert.equal(
    (await new SourceService(env, p).owned(url.id)).refresh_paused,
    true,
  );
  await change(url.id, "resume_refresh");
  assert.equal(
    (await new SourceService(env, p).owned(url.id)).refresh_paused,
    false,
  );
  await change(url.id, "delete");
  await assert.rejects(() => new SourceService(env, p).owned(url.id), {
    code: "not_found",
  });
  await change(source.id, "delete");
  await assert.rejects(() => lifecycle.impact(source.id), {
    code: "not_found",
  });
}
