import { SubscriptionLinksService } from "../../src/services/subscription-links.ts";
import { CredentialService } from "../../src/services/credentials.ts";
import { keyCreateSchema } from "@palsproxy/contracts";
import { ActivityService } from "../../src/services/activity.ts";
import { SubscriptionGenerationRequest } from "../../src/services/subscription-generation-request.ts";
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
export async function subscriptionGenerationRequestContract(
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
  async function sql(statement: string) {
    if (env.PG) return env.PG.transaction((tx) => tx.query(statement));
    return env.DB!.prepare(statement).all();
  }
  async function count(table: string) {
    const row = env.PG
      ? await env.PG.transaction((tx) =>
          tx.first<{ n: string }>(`SELECT COUNT(*) AS n FROM ${table}`),
        )
      : await env
          .DB!.prepare(`SELECT COUNT(*) AS n FROM ${table}`)
          .first<{ n: number }>();
    return Number(row!.n);
  }
  const requests = new SubscriptionGenerationRequest(env, alice);
  const key = "generation-request-first";
  const first = await requests.request(sub.id, sub.revision, key);
  assert.deepEqual(await requests.request(sub.id, sub.revision, key), first);
  assert.equal(await count("subscription_generation_requests"), 1);
  const service = new SubscriptionGenerationService(env);
  const [claim] = await service.repo.claim(1, sub.id);
  assert(claim);
  const second = await requests.request(
    sub.id,
    sub.revision,
    "generation-request-second",
  );
  assert.notEqual(second.request_id, first.request_id);
  assert.equal((await service.repo.claim(1, sub.id)).length, 0);
  assert.equal(await service.execute(claim), true);
  assert.equal(await count("subscription_generations"), 1);
  assert.deepEqual(await requests.request(sub.id, sub.revision, key), first);
  const history = await new SubscriptionGenerationHistory(env, alice).list(
    sub.id,
  );
  assert.equal(history.queued, false);
  assert.equal(history.items.length, 1);
  const activity = await new ActivityService(env, alice).list({});
  for (const id of [first.request_id, second.request_id]) {
    const event = activity.items.find((e) => e.id === id);
    assert.equal(event?.target?.kind, "subscription_generation");
    assert.equal(event?.target?.version, history.items[0].sequence);
  }

  const rows = env.PG
    ? (
        await env.PG.transaction((tx) =>
          tx.query<{ generation_sequence: string }>(
            "SELECT generation_sequence FROM subscription_generation_requests",
          ),
        )
      ).rows
    : (
        await env
          .DB!.prepare(
            "SELECT generation_sequence FROM subscription_generation_requests",
          )
          .all<{ generation_sequence: number }>()
      ).results;
  assert(
    rows.every(
      (r) => Number(r.generation_sequence) === history.items[0].sequence,
    ),
  );
  await assert.rejects(() =>
    new SubscriptionGenerationRequest(env, p).request(
      sub.id,
      sub.revision,
      "generation-request-other",
    ),
  );
  await sql("DELETE FROM auth_rate_limits");
  const [a, b] = await Promise.all([
    requests.request(sub.id, sub.revision, "generation-concurrent-a"),
    requests.request(sub.id, sub.revision, "generation-concurrent-b"),
  ]);
  assert.notEqual(a.request_id, b.request_id);
  assert.deepEqual(
    await requests.request(sub.id, sub.revision, "generation-concurrent-a"),
    a,
  );
  assert.deepEqual(
    await requests.request(sub.id, sub.revision, "generation-concurrent-b"),
    b,
  );
  const link = await new SubscriptionLinksService(env, alice).create(
    sub.id,
    sub.revision,
    { label: "Activity link" },
    "activity-link-create",
  );
  const latest = await new ActivityService(env, alice).list({});
  assert.equal(
    latest.items.find((e) => e.resource_id === asset.id)?.target?.kind,
    "recipe",
  );
  assert.equal(
    latest.items.find((e) => e.resource_id === asset.id)?.target?.version,
    1,
  );
  const linked = latest.items.find(
    (e) => e.resource_id === link.link.id,
  )?.target;
  assert.equal(linked?.kind, "subscription_link");
  assert.equal(linked?.parent_id, sub.id);
  const ownActivity = await new ActivityService(env, p).list({});
  assert.equal(
    ownActivity.items.find((e) => e.resource_id === source.id)?.target?.kind,
    "source",
  );
  const credentials = new CredentialService(env, alice);
  const ki = keyCreateSchema.parse({
    name: "Activity only",
    scopes: ["activity:read"],
    resource_policy: {
      groups: { existing_ids: [], allow_create: false },
      members: { existing_ids: [] },
    },
    expires_in_days: 1,
  });
  const activityKey = await credentials.createKey(ki, "activity-reader-key");
  const kp: Principal = {
    ...alice,
    kind: "key",
    key_id: activityKey.key.id,
    hash: await digest(activityKey.token),
    scopes: ki.scopes,
    policy: ki.resource_policy,
  };
  const restricted = await new ActivityService(env, kp).list({});
  assert(restricted.items.some((e) => e.resource_id === asset.id));
  assert(
    restricted.items
      .filter((e) => [asset.id, sub.id, link.link.id].includes(e.resource_id))
      .every((e) => e.target === null),
  );
  await credentials.revokeKey(activityKey.key.id);
  await assert.rejects(() => new ActivityService(env, kp).list({}));
}
