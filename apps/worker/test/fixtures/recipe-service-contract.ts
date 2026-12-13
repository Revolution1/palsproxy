import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { TestContext } from "node:test";
import {
  sourceCreateSchema,
  subscriptionInputSchema,
  keyCreateSchema,
  recipeBundleSchema,
} from "@palsproxy/contracts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
import { ActivityService } from "../../src/services/activity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { RecipeLifecycleService } from "../../src/services/recipe-lifecycle.ts";
import { RecipeSharingService } from "../../src/services/recipe-sharing.ts";
import { RecipeApplicationService } from "../../src/services/recipe-application.ts";
import { RecipeCatalogService } from "../../src/services/recipe-catalog.ts";
import { RecipeService } from "../../src/services/recipes.ts";
import { SubscriptionService } from "../../src/services/subscriptions.ts";
import { SourceService } from "../../src/services/sources.ts";
import { CredentialService } from "../../src/services/credentials.ts";
import { runQuickJSRecipe } from "../../src/adapters/recipe-quickjs.ts";
import type { Principal } from "../../src/services/principal.ts";
export async function recipeServiceContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const { env } = await identityDatabase(t, provider);
  env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  await initialize(
    instanceStore(env),
    {
      siteName: "Assets",
      ownerName: "Owner",
      ownerEmail: "recipe@example.invalid",
    },
    "recipe-instance-setup",
  );
  const auth = await AuthService.create(env),
    token = await auth.bootstrap(
      "recipe@example.invalid",
      "recipe-long-password",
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
  const recipes = new RecipeService(env, p),
    subscriptions = new SubscriptionService(env, p);
  const source = await new SourceService(env, p).create(
    sourceCreateSchema.parse({
      name: "Trojan",
      kind: "manual",
      nodes: [
        {
          name: "Trojan",
          protocol: "trojan",
          server: "synthetic.invalid",
          sni: "synthetic.invalid",
          port: 443,
          password: "synthetic-recipe",
        },
      ],
    }),
    "recipe-source-create",
  );
  const template = await readFile(
    new URL(
      "../../../../packages/subscriptions/examples/template.json",
      import.meta.url,
    ),
    "utf8",
  );
  const bundle = recipeBundleSchema.parse({
    sdk_version: "1",
    target: "clash-meta",
    payload: { kind: "template", format: "json", source: template },
  });
  const first = await recipes.create(
    { name: "Template", bundle },
    "recipe-template-create",
  );
  assert.deepEqual(
    await recipes.create(
      { name: "Template", bundle },
      "recipe-template-create",
    ),
    first,
  );
  assert.deepEqual((await recipes.read(first.id, 1)).bundle, bundle);
  const changed = recipeBundleSchema.parse({
    ...bundle,
    payload: { ...bundle.payload, source: template.replace("7891", "7892") },
  });
  const second = await recipes.append(
    first.id,
    1,
    changed,
    "recipe-template-append",
  );
  assert.equal(second.version, 2);
  assert.deepEqual(
    await recipes.append(first.id, 1, changed, "recipe-template-append"),
    second,
  );
  assert.deepEqual((await recipes.read(first.id, 1)).bundle, bundle);
  assert.equal((await recipes.read(first.id, 1)).next_version, 2);
  await assert.rejects(
    recipes.append(first.id, 1, bundle, "recipe-template-stale"),
    { code: "revision_conflict" },
  );
  const input = subscriptionInputSchema.parse({
    name: "Bound",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
    template: { recipe_id: first.id, version: 1 },
  });
  const sub = await subscriptions.create(input, "recipe-bound-subscription");
  assert.equal(sub.template?.version, 1);
  assert.equal((await recipes.list()).items[0].subscription_count, 1);
  const catalog = new RecipeCatalogService(env, p);
  const versions = await catalog.versions(first.id);
  assert.deepEqual(
    versions.items.map((v) => [v.version, v.subscription_count]),
    [
      [2, 0],
      [1, 1],
    ],
  );
  assert.equal(versions.latest_version, 2);
  assert.deepEqual(
    (await catalog.versions(first.id, "2")).items.map((v) => v.version),
    [1],
  );
  assert.deepEqual(
    (await catalog.dependencies(first.id, "", "1")).items[0].bindings,
    [{ kind: "template", version: 1 }],
  );
  assert.equal((await catalog.dependencies(first.id, "", "2")).items.length, 0);
  await assert.rejects(catalog.dependencies(first.id, "", "3"));
  let runs = 0;
  env.RECIPE_RUNNER = async (code, nodes, params) => {
    runs++;
    return runQuickJSRecipe(code, nodes, undefined, params);
  };
  const scriptBundle = recipeBundleSchema.parse({
    sdk_version: "1",
    target: "clash-meta",
    payload: {
      kind: "script",
      language: "javascript",
      source: `export default ctx=>{if('password' in ctx.nodes[0]||typeof fetch!=='undefined')throw Error('unsafe');return {sdk_version:'1',target:'clash-meta',nodes:ctx.nodes.map(n=>({ref:n.ref})),groups:[{id:'all',name:'All',type:'select',members:ctx.nodes.map(n=>({kind:'node',ref:n.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'all'}}]}}`,
    },
  });
  const script = await recipes.create(
    { name: "Script", bundle: scriptBundle },
    "recipe-script-create",
  );
  assert.equal(runs, 0);
  await subscriptions.update(sub.id, 1, {
    ...input,
    template: null,
    script: { recipe_id: script.id, version: 1 },
  });
  assert.equal(runs, 1);
  assert.equal((await subscriptions.get(sub.id)).script?.recipe_id, script.id);
  assert.equal(
    (await recipes.list("", "template")).items[0].subscription_count,
    0,
  );
  const credentials = new CredentialService(env, p),
    ki = keyCreateSchema.parse({
      name: "Bound writer",

      expires_in_days: 1,
    }),
    key = await credentials.createKey(ki, "recipe-binding-key-create");
  const kp: Principal = {
      ...p,
      kind: "key",
      key_id: key.key.id,
      hash: await digest(key.token),


    },
    keyed = new SubscriptionService(env, kp);
  const keyCatalog = new RecipeCatalogService(env, kp);
  assert.equal((await keyCatalog.dependencies(script.id)).items[0].id, sub.id);
  assert.equal((await catalog.dependencies(first.id)).items.length, 0);
  const nextScript = await new RecipeService(env, kp).append(
    script.id, 1, scriptBundle, "member-key-script-revision",
  );
  assert.equal(nextScript.version, 2);
  const activity = await new ActivityService(env, kp).list({ object: "recipe", resource_id: script.id });
  assert.equal(activity.items[0]?.target?.id, script.id);
  assert.equal((await keyed.get(sub.id)).script?.version, 1);
  const application = new RecipeApplicationService(env, kp);
  const proposal = await application.preview(script.id, nextScript.version);
  assert.deepEqual(proposal.subscriptions.map((s) => s.id), [sub.id]);
  await application.apply(script.id, nextScript.version, proposal.impact_token);
  assert.equal((await subscriptions.get(sub.id)).script?.version, 2);
  const validate = keyed.validate.bind(keyed);
  keyed.validate = async (...args) => {
    const result = await validate(...args);
    await credentials.revokeKey(key.key.id);
    return result;
  };
  await assert.rejects(keyed.create(input, "recipe-revoked-binding"));
  assert.equal((await subscriptions.list("")).total, 1);
  await assert.rejects(new RecipeService(env, kp).read(first.id, 1));
  await assert.rejects(keyCatalog.versions(first.id));
  await assert.rejects(keyCatalog.dependencies(script.id));
  const stored = await recipes.repo.version(p, script.id, 1);
  assert(!stored.content_ciphertext.includes("export default"));
  const lifecycle = new RecipeLifecycleService(env, p),
    sharing = new RecipeSharingService(env, p);
  assert.equal((await lifecycle.preview(script.id)).has_subscriptions, true);
  await assert.rejects(lifecycle.remove(script.id, 2, "asset-delete-bound"), {
    code: "revision_conflict",
  });
  await sharing.setPolicy(first.id, 1, { published_version: 2 });
  assert.equal((await lifecycle.preview(first.id, 2)).can_delete, false);
  await assert.rejects(
    lifecycle.removeVersion(first.id, 2, 2, "asset-delete-published"),
    { code: "revision_conflict" },
  );
  await sharing.setPolicy(first.id, 2, { published_version: null });
  assert.deepEqual(
    await lifecycle.removeVersion(first.id, 2, 2, "asset-delete-version"),
    { ok: true, remaining_version: 1 },
  );
  assert.deepEqual(
    await lifecycle.removeVersion(first.id, 2, 2, "asset-delete-version"),
    { ok: true, remaining_version: 1 },
  );
  await assert.rejects(recipes.read(first.id, 2));
  assert.equal((await catalog.versions(first.id)).latest_version, 1);
  await assert.rejects(
    lifecycle.removeVersion(first.id, 3, 1, "asset-delete-last-version"),
    { code: "revision_conflict" },
  );
  const third = await recipes.append(
    first.id,
    3,
    bundle,
    "asset-append-after-delete",
  );
  assert.equal(third.version, 3);
  const deleteKeyInput = keyCreateSchema.parse({
    name: "Asset deleter",
    expires_in_days: 7,
  });
  const deleteKey = await credentials.createKey(
    deleteKeyInput,
    "asset-deleter-key-create",
  );
  const dp: Principal = {
    ...p,
    kind: "key",
    key_id: deleteKey.key.id,
    hash: await digest(deleteKey.token),


  };
  const deleter = new RecipeLifecycleService(env, dp);
  assert.deepEqual(await deleter.remove(first.id, 4, "asset-delete-entire"), {
    ok: true,
  });
  assert.deepEqual(await deleter.remove(first.id, 4, "asset-delete-entire"), {
    ok: true,
  });
  await assert.rejects(recipes.read(first.id, 1));
  await assert.rejects(
    recipes.create({ name: "Template", bundle }, "recipe-template-create"),
    { code: "idempotency_unavailable" },
  );
  await credentials.revokeKey(deleteKey.key.id);
  await assert.rejects(deleter.remove(first.id, 4, "asset-delete-entire"));
  if (env.PG) {
    await assert.rejects(
      env.PG.transaction((tx) =>
        tx.query(
          "UPDATE recipe_versions SET content_ciphertext=content_ciphertext WHERE recipe_id=$1",
          [script.id],
        ),
      ),
    );
    await assert.rejects(
      env.PG.transaction((tx) =>
        tx.query("DELETE FROM recipe_versions WHERE recipe_id=$1", [script.id]),
      ),
    );
  } else {
    await assert.rejects(
      env
        .DB!.prepare(
          "UPDATE recipe_versions SET content_ciphertext=content_ciphertext WHERE recipe_id=?",
        )
        .bind(script.id)
        .run(),
    );
    await assert.rejects(
      env
        .DB!.prepare("DELETE FROM recipe_versions WHERE recipe_id=?")
        .bind(script.id)
        .run(),
    );
  }
  assert.deepEqual((await recipes.read(script.id, 1)).bundle, scriptBundle);
}
