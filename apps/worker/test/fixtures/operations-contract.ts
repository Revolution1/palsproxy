import { AdminOverviewService } from "../../src/services/admin-overview.ts";
import { UsagePolicyService } from "../../src/services/usage-policy.ts";
import app from "../../src/index.ts";
import { OperationsService } from "../../src/services/operations.ts";
import { scriptExecutionStore } from "../../src/repositories/script-executions.ts";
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
export async function operationsContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const f = await identityDatabase(t, provider),
    { env } = f;
  env.POSTGRES_FEATURE_SET = "identity-preview";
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

  const operations = new OperationsService(env, p);
  const url = await new SourceService(env, alice).create(
    sourceCreateSchema.parse({
      name: "Operations URL",
      kind: "subscription_url",
      url: "https://operations.invalid/source",
    }),
    "operations-url-create",
  );
  const jobId = url.remote!.sync!.id;
  let list = await operations.list({ kind: "sync", task_id: jobId });
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].can_cancel, true);
  assert.equal(list.components.agents, 0);
  assert(!JSON.stringify(list).includes("operations.invalid"));
  await assert.rejects(() => new OperationsService(env, alice).list({}), {
    code: "forbidden",
  });
  const cancellation = "operations-cancel-original";
  await operations.act("sync", jobId, { action: "cancel" }, cancellation);
  await operations.act("sync", jobId, { action: "cancel" }, cancellation);
  assert.equal(await count("operation_control_receipts"), 1);
  assert.equal(
    (await operations.list({ task_id: jobId })).items[0].state,
    "cancelled",
  );
  await assert.rejects(
    () => operations.act("sync", jobId, { action: "retry" }, cancellation),
    { code: "idempotency_conflict" },
  );
  const generation = new SubscriptionGenerationService(env);
  await generation.repo.initialize();
  await sql(
    `UPDATE subscription_generation_state SET status='failed',error_code='subscription_empty',lease_until=0 WHERE subscription_id='${sub.id}'`,
  );
  list = await operations.list({ kind: "generation", state: "attention" });
  assert.equal(list.items[0].can_retry, true);
  await assert.rejects(
    () =>
      operations.act(
        "generation",
        sub.id,
        { action: "retry", revision: 999 },
        "operations-stale-retry",
      ),
    { code: "revision_conflict" },
  );
  const retry = "operations-generation-retry";
  await operations.act(
    "generation",
    sub.id,
    { action: "retry", revision: sub.revision },
    retry,
  );
  assert.equal(
    (await operations.list({ kind: "generation", task_id: sub.id })).items[0]
      .state,
    "pending",
  );
  await sql(
    `UPDATE subscription_generation_state SET status='failed' WHERE subscription_id='${sub.id}'`,
  );
  await operations.act(
    "generation",
    sub.id,
    { action: "retry", revision: sub.revision },
    retry,
  );
  assert.equal(
    (await operations.list({ kind: "generation", task_id: sub.id })).items[0]
      .state,
    "failed",
  );
  const scripts = scriptExecutionStore(env),
    run = await scripts.start();
  await scripts.finish(run, true);
  const script = (await operations.list({ kind: "script", state: "attention" }))
    .items[0];
  assert.equal(script.state, "failed");
  assert.equal(script.can_retry, false);
  assert.equal(script.owner_name, null);
  const credentials = new CredentialService(env, p);
  const ki = keyCreateSchema.parse({
    name: "Operations manager",
    scopes: ["site:manage"],
    resource_policy: {
      groups: { existing_ids: [], allow_create: false },
      members: { existing_ids: [] },
    },
    expires_in_days: 1,
  });
  const key = await credentials.createKey(ki, "operations-manager-key");
  const kp: Principal = {
    ...p,
    kind: "key",
    key_id: key.key.id,
    hash: await digest(key.token),
    scopes: ki.scopes,
    policy: ki.resource_policy,
  };
  const keyed = new OperationsService(env, kp);
  await keyed.act(
    "generation",
    sub.id,
    { action: "retry", revision: sub.revision },
    "operations-key-retry",
  );
  await credentials.revokeKey(key.key.id);
  await assert.rejects(() => keyed.list({}), { code: "forbidden" });
  await assert.rejects(
    () =>
      keyed.act(
        "generation",
        sub.id,
        { action: "retry", revision: sub.revision },
        "operations-key-retry",
      ),
    { code: "forbidden" },
  );
  const headers = {
    Origin: env.APP_ORIGIN!,
    Cookie: "__Host-palsproxy_session=" + token,
    "Content-Type": "application/json",
    "Idempotency-Key": "operations-http-retry",
  };
  const response = await app.request(
    env.APP_ORIGIN + "/api/v1/admin/operations",
    { headers },
    env,
  );
  assert.equal(response.status, 200);
  assert((await response.json()).items.length >= 3);
  await sql(
    `UPDATE subscription_generation_state SET status='failed' WHERE subscription_id='${sub.id}'`,
  );
  const retried = await app.request(
    env.APP_ORIGIN + "/api/v1/admin/operations/generation/" + sub.id,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "retry", revision: sub.revision }),
    },
    env,
  );
  assert.equal(retried.status, 200);
  const summary = await new AdminOverviewService(env, p).read();
  assert.equal(summary.active_members, 2);
  assert.equal(summary.subscriptions, 1);
  assert.ok(summary.sources >= 1);
  assert.ok(summary.operation_attention!.counts.script >= 1);
  await assert.rejects(() => new AdminOverviewService(env, kp).read(), {code:"forbidden"});
  const policy = new UsagePolicyService(env, p), current = await policy.read();
  assert.equal(current.usage.subscriptions, 1);
  assert.ok(current.usage.content_bytes > 0);
  const {revision: policyRevision,...policyInput}=current.policy;
  const updated={...policyInput,daily_requests:policyInput.daily_requests+1};
  await policy.update(policyRevision, updated);
  assert.equal((await policy.read()).policy.daily_requests,updated.daily_requests);
  await assert.rejects(()=>policy.update(policyRevision,updated),{code:"revision_conflict"});
  await assert.rejects(()=>new UsagePolicyService(env,kp).update(policyRevision+1,updated),{code:provider === "d1" ? "revision_conflict" : "forbidden"});
  for(const path of ["/admin/overview","/admin/limits","/admin/database-budget"]){
    const result=await app.request(env.APP_ORIGIN+"/api/v1"+path,{headers},env);
    assert.equal(result.status,200,path);
    if(path.endsWith('database-budget'))assert.equal((await result.json()).provider,provider==='d1'?'d1':'postgres');
  }

}
