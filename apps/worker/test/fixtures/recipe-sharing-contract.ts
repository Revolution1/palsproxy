import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { recipeBundleSchema } from "@palsproxy/contracts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { RecipeService } from "../../src/services/recipes.ts";
import { RecipeSharingService } from "../../src/services/recipe-sharing.ts";
import type { Principal } from "../../src/services/principal.ts";
export async function recipeSharingContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const f = await identityDatabase(t, provider),
    { env } = f;
  env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  await initialize(
    instanceStore(env),
    {
      siteName: "Sharing",
      ownerName: "Owner",
      ownerEmail: "sharing@example.invalid",
    },
    "sharing-instance-setup",
  );
  const auth = await AuthService.create(env),
    token = await auth.bootstrap(
      "sharing@example.invalid",
      "sharing-long-password",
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
  const aliceId = await authStore(env).bindGithub(
    {
      state_hash: "state",
      verifier_hash: "verifier",
      invitation_hash: invitationHash,
      bootstrap_member_id: null,
      policy_epoch: auth.policy.github_epoch,
      expires_at: now + 60,
    },
    "sharing-alice",
    "sharing-alice@example.invalid",
    "Alice",
    now,
  );
  const aliceHash = await digest("sharing-alice-session");
  await authStore(env).issue(
    aliceHash,
    aliceId,
    "github",
    auth.policy.github_epoch,
    0,
    now,
  );
  const alice: Principal = {
    id: aliceId,
    role: "member",
    kind: "session",
    hash: aliceHash,
    created_at: now,
  };

  const assets = new RecipeService(env, p),
    sharing = new RecipeSharingService(env, p),
    reader = new RecipeSharingService(env, alice),
    copies = new RecipeService(env, alice);
  const bundle = recipeBundleSchema.parse({
    sdk_version: "1",
    target: "clash-meta",
    payload: {
      kind: "script",
      language: "javascript",
      source: "export default ctx=>({nodes:ctx.nodes});",
    },
  });
  const asset = await assets.create(
    { name: "Shared", bundle },
    "asset-sharing-create",
  );
  assert.equal((await sharing.policy(asset.id)).published_version, null);
  await assert.rejects(reader.read(asset.id));
  await assert.rejects(reader.setPolicy(asset.id, 1, { published_version: 1 }));
  await sharing.setPolicy(asset.id, 1, { published_version: 1 });
  const second = await assets.append(
    asset.id,
    1,
    bundle,
    "asset-sharing-append",
  );
  assert.equal(second.version, 2);
  assert.equal((await reader.read(asset.id)).version, 1);
  assert.deepEqual((await reader.read(asset.id)).bundle, bundle);
  assert.equal((await reader.list("")).items[0].author.id, p.id);
  await assert.rejects(copies.read(asset.id, 1));
  const copyInput = { name: "Independent", version: 1 };
  const copied = await reader.copy(
    asset.id,
    2,
    copyInput,
    "asset-sharing-copy",
  );
  assert.deepEqual((await copies.read(copied.id, 1)).bundle, bundle);
  assert.equal(
    (await new RecipeSharingService(env, alice).policy(copied.id))
      .published_version,
    null,
  );
  await sharing.setPolicy(asset.id, 2, { published_version: null });
  await assert.rejects(reader.read(asset.id));
  assert.equal((await reader.list("")).items.length, 0);
  assert.deepEqual(
    await reader.copy(asset.id, 2, copyInput, "asset-sharing-copy"),
    copied,
  );
  await sharing.setPolicy(asset.id, 3, { published_version: 2 });
  const shared = reader.repo.shared.bind(reader.repo);
  reader.repo.shared = async (principal, id) => {
    const row = await shared(principal, id);
    await sharing.setPolicy(asset.id, 4, { published_version: null });
    return row;
  };
  await assert.rejects(
    reader.copy(
      asset.id,
      4,
      { name: "Withdrawn during copy", version: 2 },
      "asset-sharing-race",
    ),
  );
  assert.equal((await copies.list()).items.length, 1);
  reader.repo.shared = shared;
  await sharing.setPolicy(asset.id, 5, { published_version: 2 });
  const recovered = await reader.copy(
    asset.id,
    6,
    { name: "Recovered", version: 2 },
    "asset-sharing-recovered",
  );
  assert.notEqual(recovered.id, copied.id);
  assert.equal((await copies.list()).items.length, 2);
  await assert.rejects(
    sharing.setPolicy(asset.id, 5, { published_version: 1 }),
  );
}
