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
export async function subscriptionGenerationContract(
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
  const service = new SubscriptionGenerationService(env);
  await service.repo.initialize();
  const [first] = await service.repo.claim();
  assert(first);
  assert.equal(await service.execute(first), true);
  assert.equal(await count("subscription_generations"), 1);
  await sql("UPDATE subscription_generation_state SET due_at=0");
  const [same] = await service.repo.claim();
  assert.equal(await service.execute(same!), true);
  assert.equal(await count("subscription_generations"), 1);
  assert.equal(await count("source_ip_issues"), 0);
  await sql("UPDATE subscription_generation_state SET due_at=0");
  const [stale] = await service.repo.claim();
  await sql("UPDATE subscription_generation_state SET lease_until=0");
  const [replacement] = await service.repo.claim();
  assert(replacement && stale);
  assert.notEqual(stale.lease_token, replacement.lease_token);
  assert.equal(await service.execute(stale), false);
  assert.equal(
    (await service.repo.current(replacement)).subscription_id,
    sub.id,
  );
  await share("private");
  assert.equal(await service.execute(replacement), true);
  assert.equal(await count("subscription_generations"), 2);
  await sql("UPDATE subscription_generation_state SET due_at=0");
  const [failed] = await service.repo.claim();
  assert.equal((await service.repo.current(failed!)).status, "failed");
  await service.repo.discard(failed!);
  const history = await new SubscriptionGenerationHistory(env, alice).list(
    sub.id,
  );
  assert.equal(history.status, "failed");
  assert.equal(history.items.length, 2);
  assert(!JSON.stringify(history).includes("synthetic-subscription"));
  await assert.rejects(() =>
    new SubscriptionGenerationHistory(env, p).list(sub.id),
  );
  await share("circle");
  // Fill this isolated fixture in SQL; the test exercises quota rollback, not
  // megabyte-sized native SQL transport through the optional local proxy.
  await sql("UPDATE usage_policy SET content_bytes=10485760 WHERE id=1");
  await sql(
    env.PG
      ? "UPDATE source_snapshots SET sealed_nodes=repeat('x',1048576)"
      : "UPDATE source_snapshots SET sealed_nodes=hex(zeroblob(524288))",
  );
  await sql("UPDATE usage_policy SET content_bytes=1048576 WHERE id=1");
  const [quota] = await service.repo.claim();
  assert(quota);
  await assert.rejects(
    () =>
      service.repo.finish(
        quota,
        {
          status: "succeeded",
          error_code: null,
          node_count: 1,
          fingerprint: "quota-test",
          output_ciphertext: "x".repeat(4096),
          node_changes: null,
        },
        { sources: [], managed: [] },
      ),
    (error: unknown) =>
      (error as { code?: string }).code === "usage_content_limit" ||
      String(error).includes("usage_content_limit"),
  );
  assert.equal(await count("subscription_generations"), 2);
  assert.equal((await service.repo.current(quota)).status, "failed");
  assert.equal(
    await service.repo.finish(quota, {
      status: "failed",
      error_code: "usage_content_limit",
      node_count: null,
      fingerprint: null,
      output_ciphertext: null,
      node_changes: null,
    }),
    true,
  );
  assert.equal(await count("subscription_generations"), 3);
  await sql("UPDATE subscription_generation_state SET due_at=0");
  await sql("UPDATE usage_policy SET daily_builds=1 WHERE id=1");
  assert.deepEqual(await service.repo.claim(), []);
}
