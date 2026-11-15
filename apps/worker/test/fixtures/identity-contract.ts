import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { identityDatabase } from "./identity-database.ts";
import { AuthService } from "../../src/services/auth.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { initialize, systemStatus, digest } from "../../src/services/setup.ts";
export async function identityContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const f = await identityDatabase(t, provider),
    email = "owner@example.invalid",
    password = "isolated-long-password-for-identity-1",
    next = "isolated-replacement-password-2";
  const input = {
      siteName: "Identity parity",
      ownerName: "Owner",
      ownerEmail: email,
    },
    key = "identity-setup-request-0001";
  assert.equal(
    (await systemStatus(instanceStore(f.env), f.env.SETUP_SECRET)).initialized,
    false,
  );
  assert.deepEqual(await initialize(instanceStore(f.env), input, key), {
    initialized: true,
    replayed: false,
  });
  assert.deepEqual(await initialize(instanceStore(f.env), input, key), {
    initialized: true,
    replayed: true,
  });
  await assert.rejects(
    initialize(instanceStore(f.env), { ...input, siteName: "Different" }, key),
    { code: "instance_already_initialized" },
  );
  t.diagnostic("identity phase: setup completed");
  const auth = await AuthService.create(f.env);
  t.diagnostic("identity phase: policy created");
  const methods = await auth.methods();
  t.diagnostic("identity phase: methods checked");
  assert.equal(methods.owner_binding_required, true);
  await assert.rejects(auth.bootstrap(email, password, "incorrect-secret"), {
    code: "authentication_required",
  });
  const token = await auth.bootstrap(email, password, f.env.SETUP_SECRET!);
  t.diagnostic("identity phase: owner bootstrap completed");
  const session = await auth.session(token);
  assert.ok(session);
  assert.equal(session.role, "owner");
  assert.equal(session.normalized_email, email);
  assert.equal(await f.count("members"), 1);
  assert.equal(await f.count("password_credentials"), 1);
  await assert.rejects(auth.bootstrap(email, password, f.env.SETUP_SECRET!), {
    code: "owner_already_bound",
  });
  await assert.rejects(auth.login(email, "incorrect-password"), {
    code: "invalid_credentials",
  });
  const second = await auth.login(email, password);
  assert.ok(await auth.session(second));
  await assert.rejects(auth.changePassword(token, next, "incorrect-password"), {
    code: "invalid_credentials",
  });
  await auth.changePassword(token, next, password);
  t.diagnostic("identity phase: password rotation completed");
  assert.equal(await auth.session(token), null);
  assert.equal(await auth.session(second), null);
  await assert.rejects(auth.login(email, password), {
    code: "invalid_credentials",
  });
  const current = await auth.login(email, next);
  assert.ok(await auth.session(current));
  await f.setStatus(session.id, "suspended");
  assert.equal(await auth.session(current), null);
  await f.setStatus(session.id, "active");
  assert.equal(await auth.session(current), null);
  const last = await auth.login(email, next);
  await auth.logout(last);
  assert.equal(await auth.session(last), null);
  t.diagnostic("identity phase: logout and suspension completed");
  const row = {
    state_hash: await digest("oauth-state"),
    verifier_hash: await digest("oauth-verifier"),
    invitation_hash: null,
    bootstrap_member_id: null,
    policy_epoch: auth.policy.github_epoch,
    expires_at: Math.floor(Date.now() / 1000) + 60,
  };
  await authStore(f.env).putOAuth(row);
  assert.equal(
    await authStore(f.env).consumeOAuth(
      row.state_hash,
      "wrong",
      Math.floor(Date.now() / 1000),
    ),
    null,
  );
  assert.deepEqual(
    await authStore(f.env).consumeOAuth(
      row.state_hash,
      row.verifier_hash,
      Math.floor(Date.now() / 1000),
    ),
    row,
  );
  assert.equal(
    await authStore(f.env).consumeOAuth(
      row.state_hash,
      row.verifier_hash,
      Math.floor(Date.now() / 1000),
    ),
    null,
  );
  const now = Math.floor(Date.now() / 1000),
    invitation = await digest("shared-invitation");
  await f.invite("shared-invitation", invitation, session.id, now);
  assert.deepEqual(await authStore(f.env).invitationPreview(invitation), {
    site_name: input.siteName,
    invitation: { expires_at: now + 3600, consumed_at: null, revoked_at: null },
  });
  const inviteRow = { ...row, invitation_hash: invitation };
  const results = await Promise.allSettled(
    ["github-a", "github-b"].map((githubId) =>
      f.scoped((env) =>
        authStore(env).bindGithub(
          inviteRow,
          githubId,
          githubId + "@example.invalid",
          githubId,
          now,
        ),
      ),
    ),
  );
  assert.equal(
    results.filter((r) => r.status === "fulfilled").length,
    1,
    "A single invitation admits exactly one concurrent identity",
  );
  assert.equal(
    await f.count("members"),
    2,
    "A losing admission leaves no orphan member",
  );
  const winner = results.findIndex((r) => r.status === "fulfilled"),
    githubId = winner === 0 ? "github-a" : "github-b";
  const memberId = (results[winner] as PromiseFulfilledResult<string>).value;
  assert.equal(
    await authStore(f.env).bindGithub(
      inviteRow,
      githubId,
      githubId + "@example.invalid",
      githubId,
      now,
    ),
    memberId,
  );
  assert.equal((await authStore(f.env).githubMember(githubId))?.id, memberId);
  const githubToken = "f".repeat(64);
  await authStore(f.env).issue(
    await digest(githubToken),
    memberId,
    "github",
    auth.policy.github_epoch,
    0,
    now,
    auth.policy.session_days,
  );
  assert.equal((await auth.session(githubToken))?.id, memberId);
  await f.setStatus(memberId, "suspended");
  assert.equal(await auth.session(githubToken), null);
  await assert.rejects(
    authStore(f.env).bindGithub(
      inviteRow,
      githubId,
      githubId + "@example.invalid",
      githubId,
      now,
    ),
    { code: "authentication_required" },
  );
  const recoverable = await digest("rollback-invitation");
  await f.invite("rollback-invitation", recoverable, session.id, now);
  await assert.rejects(
    authStore(f.env).bindGithub(
      {
        ...row,
        invitation_hash: recoverable,
        policy_epoch: row.policy_epoch + 1,
      },
      "github-c",
      "rollback@example.invalid",
      "Rollback",
      now,
    ),
    { code: "identity_binding_failed" },
  );
  assert.equal(await f.count("members"), 2);
  const recovered = await authStore(f.env).bindGithub(
    { ...row, invitation_hash: recoverable },
    "github-c",
    "rollback@example.invalid",
    "Rollback",
    now,
  );
  assert.ok(recovered);
  assert.equal(
    await f.count("members"),
    3,
    "Failed policy admission rolls back invitation consumption",
  );
  t.diagnostic(
    "Concurrent invitation consumption, suspended identity and policy-failure rollback passed.",
  );
  const enabled = await AuthService.create({
    ...f.env,
    AUTH_CONFIG_REVISION: "2",
    AUTH_EMAIL_PASSWORD_ENABLED: "false",
  });
  assert.equal((await enabled.methods()).password.enabled, false);
  await assert.rejects(enabled.login(email, next), {
    code: "login_method_disabled",
  });
  t.diagnostic(
    "Shared initialization, password/session revocation and one-use OAuth contract passed; synthetic data only.",
  );
}
