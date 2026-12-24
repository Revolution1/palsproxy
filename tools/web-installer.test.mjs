import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createGrants,
  providers,
} from "../apps/worker/tools/installer-oauth.mjs";
import {
  env,
  form,
  installerCloud,
  ref,
} from "../apps/worker/test/fixtures/installer-cloud.mjs";
import { approvedSQL, prepareBinding } from "./web-binding.mjs";

const origin = "http://127.0.0.1:18647";
async function redirect(grants, name) {
  const url = new URL(await grants.start(name));
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  const result = new URL(url.searchParams.get("redirect_uri"));
  result.search = new URLSearchParams({
    code: "example",
    state: url.searchParams.get("state"),
  });
  return result;
}
test("OAuth binds one callback to provider, state, time and exact project permissions", async () => {
  let now = 1,
    requests = 0;
  const grants = createGrants(
    providers(env, false),
    origin,
    async () => {
      requests++;
      return Response.json({
        access_token: "example",
        refresh_token: "example",
        token_type: "Bearer",
        expires_in: 300,
        scope:
          requests === 1 ? "projects:read database:write" : "projects:read",
        project_refs: requests === 1 ? [ref] : null,
      });
    },
    () => now,
  );
  const callback = await redirect(grants, "supabase");
  await assert.rejects(grants.accept(new URL(callback.href + "invalid")));
  await assert.rejects(
    grants.accept(new URL(callback.href.replace("supabase", "cloudflare"))),
  );
  now += 300001;
  await assert.rejects(grants.accept(callback));
  assert.equal(requests, 0);
  await assert.rejects(
    grants.accept(await redirect(grants, "supabase")),
    /Unexpected grant/,
  );
  assert.throws(() => grants.get("supabase"));
  await grants.clear();
  await assert.rejects(
    grants.accept(await redirect(grants, "supabase")),
    /Unexpected grant/,
  );
  assert.throws(() => grants.get("supabase"));
});

async function setup(t, install) {
  const { options, calls, cleanup } = installerCloud(install);
  t.after(cleanup);
  const grants = createGrants(providers(env, install), origin, options.request);
  for (const name of ["cloudflare", "supabase"]) {
    const callback = await redirect(grants, name);
    await grants.accept(callback);
    await assert.rejects(grants.accept(callback));
  }
  const preview = () =>
    prepareBinding(options, grants, install, form, () => {});
  return { preview, calls, options, grants };
}
test("OAuth new install verifies package, project, subdomain and empty database before saving or publishing", async (t) => {
  const { preview, options, calls, grants } = await setup(t, true);
  assert.throws(() => approvedSQL({ ...options.site, record: {} }));
  calls.ref = "wrong";
  await assert.rejects(preview());
  calls.ref = ref;
  const plan = await preview();
  assert.equal(existsSync(options.home), false);
  assert.equal(calls.write, 0);
  calls.empty = false;
  await assert.rejects(plan.apply());
  assert.equal(existsSync(options.home), false);
  calls.empty = true;
  await plan.apply();
  assert.equal(calls.write, 1);
  assert.equal(calls.upload, 1);
  assert.equal(existsSync(join(options.tmp, "install.json")), false);
  const path = join(options.home, "install.json");
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.doesNotMatch(
    readFileSync(path, "utf8"),
    /example-access|example-refresh/,
  );
  await assert.rejects(plan.apply());
  assert.equal(calls.write, 1);
  assert.equal(await grants.clear(), true);
  assert.equal(calls.revoke, 2);
});
test("adoption rechecks live version and saves only the original settings", async (t) => {
  const { preview, calls, options, grants } = await setup(t, false);
  const plan = await preview();
  calls.version = "changed";
  await assert.rejects(plan.apply());
  assert.equal(existsSync(options.home), false);
  await (await preview()).apply();
  assert.equal(existsSync(join(options.home, "install.json")), false);
  assert.equal(
    JSON.parse(readFileSync(join(options.home, "instance.json")))
      .INSTANCE_ORIGIN,
    form.origin,
  );
  assert.equal(calls.write + calls.upload, 0);
  await grants.clear();
  await assert.rejects(preview());
});

test("loss of authorization after SQL preserves recovery keys and stops before upload", async (t) => {
  const { preview, calls, options, grants } = await setup(t, true);
  const original = options.request;
  options.request = async (url, init) => {
    if (calls.write && new URL(url).hostname === "api.supabase.com")
      return new Response(null, { status: 401 });
    return original(url, init);
  };
  const plan = await preview();
  await assert.rejects(plan.apply());
  assert.equal(calls.write, 1);
  assert.equal(calls.upload, 0);
  assert.ok(existsSync(join(options.home, "install.json")));
  await grants.clear();
});
