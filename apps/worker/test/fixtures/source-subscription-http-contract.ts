import { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import app from "../../src/index.ts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import type { Principal } from "../../src/services/principal.ts";
export async function sourceSubscriptionHTTPContract(
  t: TestContext,
  provider: "d1" | "supabase_rpc",
  cloudRuntime = false,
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
    aliceToken = await digest("subscription-alice-session"),
    hash = await digest(aliceToken);
  await authStore(env).issue(
    hash,
    aid,
    "github",
    auth.policy.github_epoch,
    0,
    now,
  );
  env.APP_ORIGIN = "http://localhost";
  env.DISTRIBUTION_IP_MODE = "local";
  let cloud:
    | Awaited<ReturnType<typeof import("./supabase-rpc-worker.ts").rpcWorker>>
    | undefined;
  const backgroundCloud =
    cloudRuntime && process.env.PALSPROXY_TEST_BACKGROUND_CLOUD === "1";
  const sourceOnly = process.env.PALSPROXY_TEST_BACKGROUND_ONLY_SOURCE === "1";
  try {
    if (cloudRuntime) {
      assert.equal(provider, "supabase_rpc");
      assert.equal(process.env.PALSPROXY_TEST_RPC_WORKER, "1");
      const { rpcWorker } = await import("./supabase-rpc-worker.ts");
      const folder = resolve("work/identity-rpc-test", env.PG!.options.schema);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      cloud = await rpcWorker({
        origin: env.SUPABASE_URL!,
        rpc: env.SUPABASE_IDENTITY_FUNCTION!,
        apiKey: env.SUPABASE_SECRET_KEY!,
        folder,
        application: {
          entry: resolve("apps/worker/src/entry-supabase.ts"),
          setupSecret: env.SETUP_SECRET!,
          dataEncryptionKey: env.DATA_ENCRYPTION_KEY,
          ...(backgroundCloud
            ? {
                backgroundCrons: sourceOnly
                  ? ["*/3 * * * *"]
                  : ["1-59/3 * * * *", "*/3 * * * *"],
              }
            : {}),
          vars: {
            ...(backgroundCloud
              ? {
                  BACKGROUND_EXECUTION_MODE: "durable",
                  BACKGROUND_CRONS_JSON: JSON.stringify({
                    subscriptions: "1-59/3 * * * *",
                    maintenance: "*/3 * * * *",
                  }),
                  DATABASE_LIMITS_JSON: JSON.stringify({
                    maintenance_slot_seconds: 60,
                  }),
                }
              : {}),
            DATABASE_PROVIDER: "postgres",
            DATABASE_WRITE_BUDGET_MODE: "off",
            POSTGRES_FEATURE_SET: "identity-preview",
            POSTGRES_OPTIONS_JSON: '{"transport":"supabase_rpc"}',
            AUTH_EMAIL_PASSWORD_ENABLED: "true",
            AUTH_GITHUB_ENABLED: "true",
            AUTH_CONFIG_REVISION: "1",
            DISTRIBUTION_IP_MODE: "cloudflare",
          },
        },
      });

      let ready = await cloud.api("/api/v1/system/status");
      for (let i = 0; i < 10 && ready.status !== 200; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        ready = await cloud.api("/api/v1/system/status");
      }
      assert.equal(ready.status, 200);
    }
    const backgroundDeadline = Date.now() + 18 * 60_000;
    async function waitForCron(phase: string, ready: () => Promise<boolean>) {
      let polls = 0;
      while (Date.now() < backgroundDeadline) {
        if (await ready()) {
          t.diagnostic("cron verified: " + phase);
          return;
        }
        if (polls++ % 6 === 0) t.diagnostic("waiting for cron: " + phase);
        await new Promise((r) => setTimeout(r, 10000));
      }
      assert.fail("Cloud cron deadline: " + phase);
    }
    let sequence = 0;
    async function request(
      path: string,
      session = token,
      method = "GET",
      body?: unknown,
      revision?: number,
    ) {
      if (cloud)
        return cloud.api("/api/v1" + path, method, body, {
          Cookie: "__Host-palsproxy_session=" + session,
          "Idempotency-Key":
            "http-contract-" + String(++sequence).padStart(8, "0"),
          ...(revision ? { "If-Match": `"${revision}"` } : {}),
        });
      return app.request(
        "http://localhost/api/v1" + path,
        {
          method,
          headers: {
            Origin: "http://localhost",
            Cookie: "palsproxy_session=" + session,
            "Content-Type": "application/json",
            "Idempotency-Key":
              "http-contract-" + String(++sequence).padStart(8, "0"),
            ...(revision ? { "If-Match": `"${revision}"` } : {}),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
        env,
      );
    }
    async function json(response: Response, status = 200) {
      const body = await response.json();
      assert.equal(
        response.status,
        status,
        body.error?.code ?? "unexpected HTTP status",
      );
      return body;
    }
    const node = (name: string) => ({
      name,
      protocol: "trojan",
      server: "synthetic.invalid",
      sni: "synthetic.invalid",
      port: 443,
      password: "http-fixture-secret",
    });
    const first = await json(
      await request("/sources", token, "POST", {
        name: "First",
        kind: "manual",
        nodes: [node("Original")],
      }),
      201,
    );
    const second = await json(
      await request("/sources", token, "POST", {
        name: "Second",
        kind: "manual",
        nodes: [node("Second node")],
      }),
      201,
    );
    assert.equal(
      (await request(`/sources/${first.id}`, aliceToken)).status,
      404,
    );
    async function share(id: string, visibility: "circle" | "private") {
      const preview = await json(
        await request(`/sources/${id}/sharing/preview`, token, "POST", {
          sharing: { visibility, groups: [], excluded_member_ids: [] },
          distribution: null,
        }),
      );
      await json(
        await request(
          `/sources/${id}/sharing`,
          token,
          "PUT",
          { ...preview.proposal, preview_token: preview.preview_token },
          preview.revision,
        ),
      );
    }
    await share(first.id, "circle");
    await share(second.id, "circle");
    const sources = await json(await request("/sources", aliceToken));
    assert.equal(sources.items.length, 2);
    assert(!JSON.stringify(sources).includes("http-fixture-secret"));
    const recipe = await json(
      await request("/recipes", aliceToken, "POST", {
        name: "HTTP template",
        bundle: {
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
        },
      }),
      201,
    );
    const subscription = await json(
      await request("/subscriptions", aliceToken, "POST", {
        name: "Multi source",
        target: "clash-meta",
        inputs: [first, second].map((s) => ({
          source_id: s.id,
          required: true,
          selector: { mode: "all" },
        })),
        template: { recipe_id: recipe.id, version: 1 },
      }),
      201,
    );
    if (backgroundCloud && !sourceOnly)
      await waitForCron("subscription generation", async () => {
        const state = await env.PG!.read((tx) =>
          tx.first<{ status: string; checked_revision: number }>(
            "SELECT status,checked_revision FROM subscription_generation_state WHERE subscription_id=$1",
            [subscription.id],
          ),
        );
        return (
          state?.status === "succeeded" &&
          state.checked_revision === subscription.revision
        );
      });
    const link = await json(
      await request(`/subscriptions/${subscription.id}/link`, aliceToken),
    );
    const downloadPath = new URL(link.url).pathname.replace("/api/v1", "");
    const before = await request(downloadPath, "");
    assert.equal(before.status, 200);
    assert.match(await before.text(), /Original/);
    assert.match(before.headers.get("Cache-Control")!, /no-store/);
    const owned = await json(await request(`/sources/${first.id}`));
    await json(
      await request(
        `/sources/${first.id}/nodes`,
        token,
        "PUT",
        { nodes: [node("Updated")] },
        owned.revision,
      ),
    );
    const after = await request(downloadPath, "");
    assert.equal(after.status, 200);
    assert.match(await after.text(), /Updated/);
    await share(first.id, "private");
    const revoked = await request(downloadPath, "");
    assert.notEqual(revoked.status, 200);
    assert.notEqual(revoked.status, 304);
    assert(!(await revoked.text()).includes("http-fixture-secret"));
    assert.equal(
      (await request(`/sources/${first.id}`, aliceToken)).status,
      404,
    );
    if (cloud) {
      // Public echo fixture contains only synthetic data; never send real upstream credentials.
      const upstream =
        "https://httpbingo.org/base64/" +
        Buffer.from(
          "trojan://fixture-secret@synthetic.invalid:443?security=tls#URL",
        ).toString("base64");
      const imported = await json(
        await request("/sources", token, "POST", {
          name: "External URL import",
          ...(backgroundCloud ? { refresh_interval_seconds: 3600 } : {}),
          kind: "subscription_url",
          url: upstream,
        }),
        201,
      );
      let current = imported;
      for (
        let attempt = 0;
        attempt < 20 && current.remote?.sync?.state !== "succeeded";
        attempt++
      ) {
        if (["failed", "cancelled"].includes(current.remote?.sync?.state))
          break;
        await new Promise((r) => setTimeout(r, 1500));
        current = await json(await request(`/sources/${imported.id}`));
      }
      assert.equal(
        current.remote?.sync?.state,
        "succeeded",
        current.remote?.sync?.error_code ?? "URL import unfinished",
      );
      assert.equal(current.nodes.length, 1);
      const snapshot = current.snapshot_id;
      // Advance only this isolated fixture's last-attempt clock; keep production limits unchanged.
      await env.PG!.transaction((tx) =>
        tx.query(
          "UPDATE source_fetch_attempts SET attempted_at=attempted_at-7200 WHERE source_id=$1",
          [imported.id],
        ),
      );
      await json(
        await request(
          `/sources/${imported.id}/refresh`,
          token,
          "POST",
          {},
          current.revision,
        ),
      );
      current = await json(await request(`/sources/${imported.id}`));
      assert.equal(current.remote?.sync?.state, "succeeded");
      assert.notEqual(current.snapshot_id, snapshot);
      assert.equal(current.nodes.length, 1);
      if (backgroundCloud) {
        const manualSnapshot = current.snapshot_id;
        await env.PG!.transaction(async (tx) => {
          await tx.query(
            "UPDATE source_fetch_attempts SET attempted_at=attempted_at-7200 WHERE source_id=$1",
            [imported.id],
          );
          await tx.query(
            "UPDATE source_refresh_schedules SET next_run_at=0 WHERE source_id=$1",
            [imported.id],
          );
        });
        await waitForCron("source refresh", async () => {
          const state = await env.PG!.read((tx) =>
            tx.first<{ snapshot_id: string }>(
              "SELECT snapshot_id FROM sources WHERE id=$1",
              [imported.id],
            ),
          );
          return !!state && state.snapshot_id !== manualSnapshot;
        });
        const fresh = await json(await request(`/sources/${imported.id}`));
        assert.equal(fresh.remote?.refresh?.status, "active");
        assert.equal(fresh.remote?.sync?.state, "succeeded");
        assert.equal(fresh.nodes.length, 1);
      }
    }
  } finally {
    await cloud?.dispose();
  }
}
