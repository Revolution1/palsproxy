import { readFile } from "node:fs/promises";
import { RecipeService } from "../../src/services/recipes.ts";
import { SubscriptionDownload } from "../../src/services/subscription-download.ts";
import { SubscriptionOutput } from "../../src/services/subscription-output.ts";
import { SourceReader } from "../../src/services/source-reader.ts";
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
export async function subscriptionDeliveryIdentityContract(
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
  assert.deepEqual(resolved.template, bundle.payload);
  assert.equal(
    (await new SubscriptionOutput(env, resolved.p).prepare(resolved.inputs))
      .nodes.length,
    1,
  );
  assert.equal(
    await download.repo.template(resolved.p, "template", asset.id, 2),
    null,
  );
  const unrelated = await new SourceService(env, p).create(
    sourceCreateSchema.parse({
      name: "Other",
      kind: "manual",
      nodes: [
        {
          name: "Other",
          protocol: "trojan",
          server: "other.invalid",
          sni: "other.invalid",
          port: 443,
          password: "synthetic-other",
        },
      ],
    }),
    "delivery-unrelated-create",
  );
  const unrelatedPreview = await sharing.preview(
    unrelated.id,
    sourceSharingProposalSchema.parse({
      sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
      distribution: null,
    }),
  );
  await sharing.save(unrelated.id, unrelatedPreview.revision, {
    ...unrelatedPreview.proposal,
    preview_token: unrelatedPreview.preview_token,
  });
  assert.equal(
    (await new SourceReader(env, alice).get(unrelated.id)).id,
    unrelated.id,
  );
  // Even ownership or general circle visibility cannot add an unselected source to a download.
  await assert.rejects(new SourceReader(env, resolved.p).get(unrelated.id));
  const named = await links.create(
    sub.id,
    1,
    { label: "Phone" },
    "delivery-named-create",
  );
  await assert.rejects(
    new SubscriptionOutput(env, resolved.p).prepare(resolved.inputs),
  );
  const ns = await links.secret(sub.id, named.link.id),
    nr = await download.resolve(ns.token);
  assert.equal(
    (await new SubscriptionOutput(env, nr.p).prepare(nr.inputs)).nodes.length,
    1,
  );
  await links.status(sub.id, named.link.id, 2, "paused");
  await assert.rejects(download.resolve(ns.token));
  await assert.rejects(download.repo.template(nr.p, "template", asset.id, 1));
  const before = await download.resolve(secret.token);
  await share("private");
  await assert.rejects(
    new SubscriptionOutput(env, before.p).prepare(before.inputs),
  );
  await share("circle");
  await links.rotate(sub.id, "default", 3);
  await assert.rejects(download.resolve(secret.token));
  const current = await links.secret(sub.id, "default");
  assert((await download.resolve(current.token)).p);
  await svc.status(sub.id, 4, "paused");
  await assert.rejects(download.resolve(current.token));
  await assert.rejects(download.resolve("invalid"));
}
