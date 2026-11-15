import { SourceFetcher } from "../../src/adapters/source-fetch.ts";
import { SubscriptionSourceUpdatesService } from "../../src/services/subscription-source-updates.ts";
import { subscriptionSourceUpdatesStore } from "../../src/repositories/subscription-source-updates-store.ts";
import { SourceUsageService } from "../../src/services/source-usage.ts";
import { SubscriptionConfigurationService } from "../../src/services/subscription-configuration.ts";
import { CredentialService } from "../../src/services/credentials.ts";
import { keyCreateSchema } from "@palsproxy/contracts";
import { readFile } from "node:fs/promises";
import { RecipeService } from "../../src/services/recipes.ts";
import { SubscriptionDownload } from "../../src/services/subscription-download.ts";
import { recipeBundleSchema } from "@palsproxy/contracts";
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
export async function subscriptionSourceUpdatesContract(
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
      name: "Shared URL",
      kind: "subscription_url",
      url: "https://updates.example.invalid/sub",
    }),
    "updates-source-create",
  );
  const fetcher = new SourceFetcher(
    env,
    async () =>
      new Response(
        "trojan://synthetic-secret@node.example.invalid:443?security=tls#Updated",
      ),
  );
  assert.equal(
    await SourceService.runSyncJob(env, source.remote!.sync!.id, fetcher),
    true,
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
    "updates-sub-create",
  );
  const svc = new SubscriptionSourceUpdatesService(env, alice);
  const first = await svc.list(sub.id);
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].state, "succeeded");
  assert.equal(first.items[0].trigger, "manual");
  assert.deepEqual(first.items[0].changes, {
    before: 0,
    after: 1,
    added: 1,
    removed: 0,
    renamed: 0,
  });
  assert(!JSON.stringify(first).includes("synthetic-secret"));
  assert(!JSON.stringify(first).includes("node.example.invalid"));
  const ids = Array.from({ length: 55 }, () => crypto.randomUUID());
  if (env.PG)
    await env.PG.transaction((tx) =>
      tx.query(
        "INSERT INTO source_sync_jobs(id,source_id,expected_revision,state,created_at,finished_at,error_code,refresh_generation) SELECT value,$2,2,'failed',1,1,'upstream_unavailable',1 FROM jsonb_array_elements_text($1::jsonb)",
        [JSON.stringify(ids), source.id],
      ),
    );
  else
    await env.DB!.batch(
      ids.map((id) =>
        env
          .DB!.prepare(
            "INSERT INTO source_sync_jobs(id,source_id,expected_revision,state,created_at,finished_at,error_code,refresh_generation) VALUES(?,?,2,'failed',1,1,'upstream_unavailable',1)",
          )
          .bind(id, source.id),
      ),
    );
  const page = await svc.list(sub.id);
  assert.equal(page.items.length, 50);
  assert(page.next_cursor);
  const next = await svc.list(sub.id, page.next_cursor);
  assert.equal(next.items.length, 6);
  assert.equal(
    new Set([...page.items, ...next.items].map((i) => i.id)).size,
    56,
  );
  assert(
    next.items.every((i) => i.trigger === "scheduled" && i.changes === null),
  );
  await assert.rejects(
    () =>
      subscriptionSourceUpdatesStore(env, alice).listUpdates(
        alice,
        sub.id,
        999,
        0,
        0,
      ),
    { code: "revision_conflict" },
  );
  await assert.rejects(
    () => new SubscriptionSourceUpdatesService(env, p).list(sub.id),
    { code: "not_found" },
  );
  const credentials = new CredentialService(env, alice);
  const ki = keyCreateSchema.parse({
    name: "Updates",
    scopes: ["subscriptions:read", "sources:read"],
    resource_policy: {
      sources: { existing_ids: [source.id], allow_create: false },
      subscriptions: { existing_ids: [sub.id], allow_create: false },
      groups: { existing_ids: [], allow_create: false },
      members: { existing_ids: [] },
    },
    expires_in_days: 1,
  });
  const key = await credentials.createKey(ki, "updates-reader-key");
  const kp: Principal = {
    ...alice,
    kind: "key",
    key_id: key.key.id,
    hash: await digest(key.token),
    scopes: ki.scopes,
    policy: ki.resource_policy,
  };
  const keyed = new SubscriptionSourceUpdatesService(env, kp);
  assert.equal((await keyed.list(sub.id)).items.length, 50);
  await credentials.revokeKey(key.key.id);
  await assert.rejects(() => keyed.list(sub.id));
  await share("private");
  assert.deepEqual((await svc.list(sub.id)).items, []);
}
