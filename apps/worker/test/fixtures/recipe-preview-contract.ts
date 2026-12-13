import { recipePreviewStore } from "../../src/repositories/recipe-preview-store.ts";
import { SubscriptionOutput } from "../../src/services/subscription-output.ts";
import { RecipePreviewService } from "../../src/services/recipe-preview.ts";
import { runQuickJSRecipe } from "../../src/adapters/recipe-quickjs.ts";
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
export async function recipePreviewContract(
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
  const credentials = new CredentialService(env, alice);
  const ki = keyCreateSchema.parse({
    name: "Preview reader",


    expires_in_days: 1,
  });
  const key = await credentials.createKey(ki, "preview-empty-reader-key");
  const kp: Principal = {
    ...alice,
    kind: "key",
    key_id: key.key.id,
    hash: await digest(key.token),


  };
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
  const privateAsset = await new RecipeService(env, p).create(
    { name: "Owner only", bundle },
    "other-members-private-asset",
  );
  const memberAssets = new RecipeService(env, kp);
  assert.deepEqual((await memberAssets.list()).items.map((item) => item.id), [asset.id]);
  await assert.rejects(memberAssets.read(privateAsset.id, 1), { code: "not_found" });
  await assert.rejects(
    memberAssets.append(privateAsset.id, 1, bundle, "other-members-private-edit"),
    { code: "not_found" },
  );
  const preview = new RecipePreviewService(env, alice);
  const builtin = await preview.builtin({ inputs: input.inputs });
  const keyPreview = new RecipePreviewService(env, kp);
  assert.deepEqual(await keyPreview.builtin({ inputs: input.inputs }), builtin);
  assert.equal(JSON.stringify(builtin).includes("synthetic-subscription"), false);
  assert.equal(builtin.nodes.length, 1);
  assert.equal(builtin.distribution_checked, false);
  const template = await preview.preview(asset.id, 1, { inputs: input.inputs });
  assert.deepEqual(await keyPreview.preview(asset.id, 1, { inputs: input.inputs }), template);
  assert.equal(template.nodes.length, 1);
  assert(!JSON.stringify(template).includes("synthetic-subscription"));
  assert(!JSON.stringify(template).includes("synthetic.invalid"));
  env.RECIPE_RUNNER = (code, nodes, params) =>
    runQuickJSRecipe(code, nodes, undefined, params);
  const script = await recipes.create(
    {
      name: "Script",
      bundle: recipeBundleSchema.parse({
        sdk_version: "1",
        target: "clash-meta",
        payload: {
          kind: "script",
          language: "javascript",
          source: (
            await readFile(
              new URL(
                "../../../../packages/subscriptions/examples/recipe.js",
                import.meta.url,
              ),
              "utf8",
            )
          ).replace('=== "ss"', '=== "trojan"'),
        },
      }),
    },
    "preview-script-create",
  );
  const scripted = await preview.preview(script.id, 1, {
    inputs: input.inputs,
  });
  assert.equal(scripted.state, "preview");
  assert(!JSON.stringify(scripted).includes("synthetic-subscription"));
  const records = env.PG
    ? await env.PG.transaction((tx) =>
        tx.first<{ n: string }>(
          "SELECT count(*) AS n FROM source_usage_summaries",
        ),
      )
    : await env
        .DB!.prepare("SELECT count(*) AS n FROM source_usage_summaries")
        .first<{ n: number }>();
  assert.equal(Number(records!.n), 0);
  const run = env.RECIPE_RUNNER;
  env.RECIPE_RUNNER = async (...args) => {
    const result = await run!(...args);
    await share("private");
    return result;
  };
  await assert.rejects(
    () => keyPreview.preview(script.id, 1, { inputs: input.inputs }),
    { code: "revision_conflict" },
  );
  env.RECIPE_RUNNER = run;
  await assert.rejects(() => preview.builtin({ inputs: input.inputs }));
  const guard = recipePreviewStore(env);
  await assert.rejects(() => keyPreview.builtin({ inputs: input.inputs }));
  await assert.rejects(() => guard.assertCurrent(kp, null, null, [{ id: source.id, revision: source.revision }], []), { code: "revision_conflict" });
  await guard.assertCurrent(kp, null, null, [], []);
  // Change authorization after the real source reads, before the response can leave the service.
  async function rejectInFlight(change: () => Promise<unknown>) {
    const prepare = SubscriptionOutput.prototype.prepare;
    const intercepted = t.mock.method(SubscriptionOutput.prototype, "prepare",
      async function (this: SubscriptionOutput, ...args: Parameters<typeof prepare>) {
        const ready = await prepare.apply(this, args);
        await change();
        return ready;
      }, { times: 1 });
    try {
      await assert.rejects(() => keyPreview.builtin({ inputs: input.inputs }), { code: "revision_conflict" });
      assert.equal(intercepted.mock.callCount(), 1);
    } finally {
      intercepted.mock.restore();
    }
  }
  await share("circle");
  await rejectInFlight(() => share("private"));
  await share("circle");
  await rejectInFlight(() => credentials.revokeKey(key.key.id));
  await assert.rejects(() => guard.assertCurrent(kp, null, null, [], []), {
    code: "revision_conflict",
  });
}
