import { SubscriptionHistoryService } from "../../src/services/subscription-history.ts";
import { SubscriptionRestoreService } from "../../src/services/subscription-restore.ts";
import { SubscriptionFailureService } from "../../src/services/subscription-failures.ts";
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import {
  sourceCreateSchema,
  subscriptionInputSchema,
  sourceSharingProposalSchema,
  keyCreateSchema,
} from "@palsproxy/contracts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { SourceService } from "../../src/services/sources.ts";
import { SourceSharingService } from "../../src/services/source-sharing.ts";
import { SubscriptionService } from "../../src/services/subscriptions.ts";
import { CredentialService } from "../../src/services/credentials.ts";
import { readSubscriptionHistory } from "../../src/services/subscription-history-snapshot.ts";
import type { Principal } from "../../src/services/principal.ts";
export async function subscriptionServiceContract(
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
  const svc = new SubscriptionService(env, alice),
    created = await svc.create(input, "subscription-first-create");
  assert.deepEqual(
    await svc.create(input, "subscription-first-create"),
    created,
  );
  await assert.rejects(
    svc.create({ ...input, name: "Different" }, "subscription-first-create"),
    { code: "idempotency_conflict" },
  );
  assert.equal((await svc.list("", { q: "daily" })).total, 1);
  assert.equal((await svc.get(created.id)).base_node_count, 1);
  await assert.rejects(new SubscriptionService(env, p).get(created.id), {
    code: "not_found",
  });
  const link = await svc.link(created.id);
  assert.match(link.token, /^ps_/);
  const history = await svc.repo.latestHistory(aid, created.id);
  assert(history);
  assert.equal((await readSubscriptionHistory(env, history)).name, "Daily");
  assert(!history.spec_ciphertext.includes("Daily"));
  await svc.update(created.id, 1, { ...input, name: "Updated" });
  assert.equal((await svc.get(created.id)).revision, 2);
  assert.equal((await svc.link(created.id)).token, link.token);
  await assert.rejects(svc.update(created.id, 1, input), {
    code: "revision_conflict",
  });
  await assert.rejects(svc.create(input, "subscription-first-create"), {
    code: "idempotency_unavailable",
  });
  const cloned = await svc.clone(
    created.id,
    2,
    "Copy",
    "subscription-clone-create",
  );
  assert.notEqual((await svc.link(cloned.id)).token, link.token);
  await svc.status(cloned.id, 1, "paused");
  assert.equal((await svc.link(cloned.id)).status, "paused");
  await svc.rotate(cloned.id, 2);
  assert.notEqual((await svc.link(cloned.id)).token, link.token);
  await svc.status(cloned.id, 3, "active");
  await svc.setRecord(cloned.id, 4, null);
  await svc.remove(cloned.id, 5);
  await assert.rejects(svc.get(cloned.id), { code: "not_found" });
  // Change visibility after validation; neither the subscription nor its receipt may commit.
  const racing = new SubscriptionService(env, alice),
    validate = racing.validate.bind(racing);
  racing.validate = async (raw) => {
    const prepared = await validate(raw);
    await share("private");
    return prepared;
  };
  await assert.rejects(racing.create(input, "subscription-race-create"), {
    code: "revision_conflict",
  });
  assert.equal((await svc.list("")).total, 1);
  await share("circle");
  const recovered = await svc.create(input, "subscription-race-create");
  assert(recovered.id);
  const credentials = new CredentialService(env, alice),
    ki = keyCreateSchema.parse({
      name: "Subscription writer",
      scopes: [
        "sources:read",
        "subscriptions:read",
        "subscriptions:write",
        "subscriptions:links",
      ],
      resource_policy: {
        sources: { existing_ids: [source.id], allow_create: false },
        subscriptions: { existing_ids: [], allow_create: true },
        groups: { existing_ids: [], allow_create: false },
        members: { existing_ids: [] },
      },
      expires_in_days: 1,
    }),
    key = await credentials.createKey(ki, "subscription-key-create");
  const kp: Principal = {
    ...alice,
    kind: "key",
    key_id: key.key.id,
    hash: await digest(key.token),
    scopes: ki.scopes,
    policy: ki.resource_policy,
  };
  const keyed = new SubscriptionService(env, kp),
    ks = await keyed.create(input, "subscription-keyed-create");
  // Refresh the caller's resource policy, as the authentication layer does per request.
  kp.policy = {
    ...ki.resource_policy,
    subscriptions: { existing_ids: [ks.id], allow_create: true },
  };
  assert.equal((await keyed.get(ks.id)).id, ks.id);
  const changes = await Promise.allSettled([
    keyed.status(ks.id, 1, "paused"),
    keyed.status(ks.id, 1, "active"),
  ]);
  assert.equal(changes.filter((r) => r.status === "fulfilled").length, 1);
  await credentials.revokeKey(key.key.id);
  await assert.rejects(keyed.link(ks.id));
  await assert.rejects(keyed.status(ks.id, 2, "active"));
  const histories = new SubscriptionHistoryService(env, alice),
    restores = new SubscriptionRestoreService(env, alice);
  const firstHistory = (await histories.read(recovered.id)).list!.items[0];
  assert.equal(firstHistory.action, "created");
  await svc.update(recovered.id, 1, { ...input, name: "Before restore" });
  const pages = (await histories.read(recovered.id)).list!;
  assert.deepEqual(
    pages.items.map((h) => h.revision),
    [2, 1],
  );
  assert.deepEqual(
    (await histories.read(recovered.id, "2")).list!.items.map(
      (h) => h.revision,
    ),
    [1],
  );
  assert.equal(
    (await histories.read(recovered.id, "", firstHistory.id)).detail!.input
      .name,
    "Daily",
  );
  const preview = await restores.preview(recovered.id, firstHistory.id);
  assert.equal(preview.validation.status, "valid");
  assert(preview.preview_token);
  const restored = await restores.restore(
    recovered.id,
    firstHistory.id,
    2,
    preview.preview_token,
    "subscription-history-restore",
  );
  assert.equal(restored.revision, 3);
  assert.equal((await svc.get(recovered.id)).name, "Daily");
  assert.equal(
    (await histories.read(recovered.id)).list!.items[0].action,
    "restored",
  );
  assert.deepEqual(
    await restores.restore(
      recovered.id,
      firstHistory.id,
      2,
      preview.preview_token,
      "subscription-history-restore",
    ),
    restored,
  );
  const nextPreview = await restores.preview(recovered.id, firstHistory.id);
  assert(nextPreview.preview_token);
  await share("private");
  assert.equal(
    (await restores.preview(recovered.id, firstHistory.id)).validation.status,
    "blocked",
  );
  await assert.rejects(
    restores.restore(
      recovered.id,
      firstHistory.id,
      3,
      nextPreview.preview_token,
      "subscription-history-revoked",
    ),
  );
  assert.equal((await svc.get(recovered.id)).revision, 3);
  const failures = await new SubscriptionFailureService(env, alice).list(
    recovered.id,
  );
  assert.equal(failures.items[0].action, "subscription.restore_failed");
  await assert.rejects(
    new SubscriptionHistoryService(env, p).read(recovered.id),
  );
  await assert.rejects(new SubscriptionHistoryService(env, kp).read(ks.id));
  await share("circle");
}
