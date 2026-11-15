import { DistributionService } from "../../src/services/distribution.ts";
import { readFile } from "node:fs/promises";
import { RecipeService } from "../../src/services/recipes.ts";
import { SubscriptionDownload } from "../../src/services/subscription-download.ts";
import { SubscriptionOutput } from "../../src/services/subscription-output.ts";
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
export async function subscriptionDeliveryContract(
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
  const svc = new SubscriptionService(env, alice),
    sub = await svc.create(
      { ...input, template: { recipe_id: asset.id, version: 1 } },
      "delivery-parent-create",
    ),
    links = new SubscriptionLinksService(env, alice),
    download = new SubscriptionDownload(env);
  const secret = await links.secret(sub.id, "default"),
    resolved = await download.resolve(secret.token);

  async function usageCount() {
    if (env.PG)
      return env.PG.transaction(async (tx) =>
        Number(
          (await tx.first<{ n: string }>(
            "SELECT COALESCE(sum(distribution_count),0) AS n FROM source_usage_summaries WHERE source_id=$1 AND member_id=$2",
            [source.id, alice.id],
          ))!.n,
        ),
      );
    return Number(
      (await env
        .DB!.prepare(
          "SELECT COALESCE(sum(distribution_count),0) AS n FROM source_usage_summaries WHERE source_id=? AND member_id=?",
        )
        .bind(source.id, alice.id)
        .first<{ n: number }>())!.n,
    );
  }
  const generated = await download.generate(secret.token, "192.0.2.1");
  assert.equal(generated.node_count, 1);
  assert.deepEqual(generated.source_ids, [source.id]);
  assert(generated.text.includes("synthetic-subscription"));
  assert.equal(await usageCount(), 1);
  assert((await links.list(sub.id)).items[0].last_download_at);
  async function interrupted(action: () => Promise<unknown>) {
    const output = new SubscriptionOutput(
        env,
        (await download.resolve(secret.token)).p,
      ),
      reserve = output.admission.reserve.bind(output.admission);
    output.admission.reserve = async (...args) => {
      const result = await reserve(...args);
      await action();
      return result;
    };
    await assert.rejects(output.generate(input.inputs, "192.0.2.1", true));
    assert.equal(await usageCount(), 1);
  }
  await interrupted(() => share("private"));
  await share("circle");
  const policies = new DistributionService(env, p);
  await interrupted(async () => {
    const policy = await policies.get(source.id);
    await policies.set(source.id, policy.revision, {
      enabled: true,
      max_unique_ips: 1,
      window_seconds: 300,
    });
  });
  await assert.rejects(download.generate(secret.token, "192.0.2.2"));
  assert.equal(await usageCount(), 1);
  await interrupted(() => links.rotate(sub.id, "default", 1));
  await assert.rejects(download.generate(secret.token, "192.0.2.1"));
  const named = await links.create(
      sub.id,
      2,
      { label: "Client" },
      "delivery-named-final",
    ),
    namedSecret = await links.secret(sub.id, named.link.id);
  const final = await download.generate(namedSecret.token, "192.0.2.1");
  assert.equal(final.node_count, 1);
  assert.equal(await usageCount(), 2);
  assert(
    (await links.list(sub.id)).items.find((l) => l.id === named.link.id)!
      .last_download_at,
  );
}
