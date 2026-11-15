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
export async function sourceUsageContract(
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
    "usage-subscription-create",
  );
  const usage = new SourceUsageService(env, p);
  const before = await usage.list(source.id);
  assert.equal(before.summary.bound_members, 1);
  assert.equal(before.summary.distributed_members, 0);
  assert.equal(before.items[0].member_id, alice.id);
  assert.equal(before.items[0].authorization.kind, "circle");
  assert.equal(before.items[0].current_access, "available");
  const secret = await new SubscriptionLinksService(env, alice).secret(
    sub.id,
    "default",
  );
  await new SubscriptionDownload(env).generate(secret.token, "192.0.2.55");
  const after = await usage.list(source.id);
  assert.equal(after.summary.distributed_members, 1);
  assert.equal(after.items[0].distribution_count, 1);
  assert.equal(after.budget?.active_ip_count, 1);
  assert(!JSON.stringify(after).includes("Daily"));
  assert(!JSON.stringify(after).includes("192.0.2.55"));
  const batch = await usage.summaries({
    sources: [{ id: source.id, revision: after.summary.source_revision }],
  });
  assert.deepEqual(batch.items[0].summary, after.summary);
  await assert.rejects(
    () => usage.summaries({ sources: [{ id: source.id, revision: 999 }] }),
    { code: "revision_conflict" },
  );
  await assert.rejects(
    () => new SourceUsageService(env, alice).list(source.id),
    { code: "not_found" },
  );
  await share("private");
  const withdrawn = await usage.list(source.id);
  assert.equal(withdrawn.items[0].authorization.kind, "none");
  assert.equal(withdrawn.items[0].access_reason, "private");
  assert.equal(withdrawn.items[0].distribution_count, 1);
  assert.equal(withdrawn.summary.bound_members, 1);
  const empty = await new SourceService(env, p).create(
    sourceCreateSchema.parse({
      name: "Unused",
      kind: "manual",
      nodes: [
        {
          name: "Unused node",
          protocol: "trojan",
          server: "unused.invalid",
          sni: "unused.invalid",
          port: 443,
          password: "unused-secret",
        },
      ],
    }),
    "usage-empty-source",
  );
  const emptyUsage = await usage.list(empty.id);
  assert.equal(emptyUsage.summary.total_members, 0);
  assert.equal(emptyUsage.summary.node_count, 1);
  assert.deepEqual(emptyUsage.items, []);
  const credentials = new CredentialService(env, p);
  const ki = keyCreateSchema.parse({
    name: "Usage reader",
    scopes: ["sharing:usage:read"],
    resource_policy: {
      sources: { existing_ids: [source.id], allow_create: false },
      subscriptions: { existing_ids: [], allow_create: false },
      groups: { existing_ids: [], allow_create: false },
      members: { existing_ids: [] },
    },
    expires_in_days: 1,
  });
  const key = await credentials.createKey(ki, "source-usage-reader-key");
  const kp: Principal = {
    ...p,
    kind: "key",
    key_id: key.key.id,
    hash: await digest(key.token),
    scopes: ki.scopes,
    policy: ki.resource_policy,
  };
  const keyed = new SourceUsageService(env, kp);
  assert.equal((await keyed.list(source.id)).summary.distributed_members, 1);
  await assert.rejects(() => keyed.list(empty.id), { code: "not_found" });
  await credentials.revokeKey(key.key.id);
  await assert.rejects(() => keyed.list(source.id));
  const extra = Array.from({ length: 51 }, () => ({
    id: crypto.randomUUID(),
    name: "Usage fixture",
  }));
  if (env.PG)
    await env.PG.transaction(async (tx) => {
      await tx.query(
        "INSERT INTO members(id,normalized_email,display_name,role,status,created_at) SELECT x.id,x.id||'@fixture.invalid',x.name,'member','active',$2 FROM jsonb_to_recordset($1::jsonb) AS x(id TEXT,name TEXT)",
        [JSON.stringify(extra), new Date().toISOString()],
      );
      await tx.query(
        "INSERT INTO source_usage_summaries(source_id,member_id,first_distributed_at,last_distributed_at,distribution_count) SELECT $1,x.id,1,1,1 FROM jsonb_to_recordset($2::jsonb) AS x(id TEXT)",
        [source.id, JSON.stringify(extra)],
      );
    });
  else
    await env.DB!.batch(
      extra.flatMap((m) => [
        env
          .DB!.prepare(
            "INSERT INTO members(id,normalized_email,display_name,role,status,created_at) VALUES(?,?,?,'member','active',?)",
          )
          .bind(
            m.id,
            m.id + "@fixture.invalid",
            m.name,
            new Date().toISOString(),
          ),
        env
          .DB!.prepare(
            "INSERT INTO source_usage_summaries(source_id,member_id,first_distributed_at,last_distributed_at,distribution_count) VALUES(?,?,1,1,1)",
          )
          .bind(source.id, m.id),
      ]),
    );
  const page = await usage.list(source.id);
  assert.equal(page.summary.total_members, 52);
  assert.equal(page.items.length, 50);
  assert(page.next_cursor);
  const last = await usage.list(source.id, page.next_cursor);
  assert.equal(last.items.length, 2);
  assert.equal(last.summary.total_members, 52);
  assert.equal(
    new Set([...page.items, ...last.items].map((m) => m.member_id)).size,
    52,
  );
}
