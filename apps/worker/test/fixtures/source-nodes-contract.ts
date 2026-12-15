import { SourceNodeService } from "../../src/services/source-nodes.ts";
import { manualNodeSchema, manualNodeEditSchema } from "@palsproxy/contracts";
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
export async function sourceNodesContract(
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
      kind: "subscription_text",
      content: "trojan://synthetic-subscription@synthetic.invalid:443#Trojan",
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
  const nodes = new SourceNodeService(env, p);
  const before = await nodes.readAll(source.id);
  const original = before.nodes[0]!;
  const addition = manualNodeSchema.parse({
    name: "Second",
    protocol: "trojan",
    server: "second.invalid",
    sni: "second.invalid",
    port: 443,
    password: "second-secret",
  });
  const added = await nodes.addNode(
    source.id,
    before.source.revision,
    addition,
    "node-add-idempotency",
  );
  assert.deepEqual(
    await nodes.addNode(
      source.id,
      before.source.revision,
      addition,
      "node-add-idempotency",
    ),
    added,
  );
  assert.equal((await nodes.readAll(source.id)).nodes.length, 2);
  await new SubscriptionService(env, alice).create({
    ...input, name:"Follow except one",
    inputs:[{source_id:source.id,required:true,selector:{mode:"all",excluded_node_ids:[original.id]}}],
  },"node-exclude-original");
  assert.equal((await nodes.nodeImpact(source.id,original.id)).all_subscriptions,1);
  assert.equal((await nodes.nodeImpact(source.id,added.node_id)).all_subscriptions,2);
  const settings = await nodes.getNode(source.id, original.id);
  assert(!JSON.stringify(settings).includes("synthetic-subscription"));
  const impact = await nodes.nodeImpact(source.id, original.id);
  const changed = await nodes.updateNode(
    source.id,
    original.id,
    impact.revision,
    manualNodeEditSchema.parse({ ...settings.node, name: "Renamed" }),
    impact.impact_token,
  );
  assert.equal(changed.node_id, original.id);
  assert.equal(
    (await nodes.readAll(source.id)).nodes[0].password,
    original.password,
  );
  const stale = await nodes.nodeImpact(source.id, original.id);
  await new SubscriptionService(env, alice).create(
    {
      ...input,
      name: "Fixed",
      inputs: [
        {
          source_id: source.id,
          required: true,
          selector: { mode: "fixed", node_ids: [original.id] },
        },
      ],
    },
    "node-fixed-subscription",
  );
  await assert.rejects(
    () =>
      nodes.deleteNode(
        source.id,
        original.id,
        stale.revision,
        stale.impact_token,
      ),
    { code: "source_impact_changed" },
  );
  const impactAfter = await nodes.nodeImpact(source.id, original.id);
  assert.equal(impactAfter.fixed_subscriptions, 1);
  const confirmed = await nodes.confirmImpact(
    source.id,
    original.id,
    impactAfter.revision,
    impactAfter.impact_token,
  );
  const read = await nodes.readAll(source.id);
  await new SubscriptionService(env, alice).create(
    { ...input, name: "Commit race" },
    "node-commit-race-sub",
  );
  await assert.rejects(() =>
    nodes.saveNodes(
      read.source,
      read.nodes.filter((n) => n.id !== original.id).map(({ id, ...n }) => n),
      read.nodes,
      read.rules,
      "source.node_deleted",
      confirmed,
    ),
  );
  assert.equal((await nodes.readAll(source.id)).nodes.length, 2);
  const batch = await new SourceLifecycleService(env, p).impact(source.id);
  await nodes.renameNodes(source.id, batch.revision, {
    impact_token: batch.impact_token,
    rule: { find: "", replacement: "", prefix: "", suffix: " renamed", regex: false },
    renames: [
      { id: original.id, name: "First renamed" },
      { id: added.node_id, name: "Second renamed" },
    ],
  });
  const renamed = await nodes.readAll(source.id);
  assert.equal(renamed.source.revision, batch.revision + 1);
  assert.deepEqual(renamed.nodes.map(({ id, name }) => [id, name]), [
    [original.id, "First renamed"], [added.node_id, "Second renamed"],
  ]);
  const update = await new SourceLifecycleService(env, p).impact(source.id);
  const paste = {
    kind: "imported_nodes" as const,
    nodes: renamed.nodes.map(({ id, ...node }) => node),
    impact_token: update.impact_token,
  };
  await nodes.updateFromPaste(source.id, update.revision, paste);
  assert.equal((await nodes.renameRules(source.id)).rules[0].suffix, " renamed");
  assert.deepEqual((await nodes.readAll(source.id)).nodes, renamed.nodes);
  await assert.rejects(nodes.updateFromPaste(source.id, update.revision, paste), { code: "revision_conflict" });
  for (const id of [original.id, added.node_id]) {
    const current = await nodes.nodeImpact(source.id, id);
    await nodes.deleteNode(
      source.id,
      id,
      current.revision,
      current.impact_token,
    );
  }
  assert.equal((await nodes.readAll(source.id)).nodes.length, 0);
  await assert.rejects(
    () => new SourceNodeService(env, alice).readAll(source.id),
    { code: "forbidden" },
  );
}
