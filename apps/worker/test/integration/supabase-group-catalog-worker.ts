import test from "node:test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { identityDatabase } from "../fixtures/identity-database.ts";
import { rpcWorker } from "../fixtures/supabase-rpc-worker.ts";
test(
  "real Worker group catalog creates and replays through Supabase RPC",
  { timeout: 240000 },
  async (t) => {
    assert.equal(process.env.PALSPROXY_TEST_RPC_WORKER, "1");
    const f = await identityDatabase(t, "supabase_rpc");
    const folder = resolve("work/identity-rpc-test", f.env.PG!.options.schema);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const setup = randomBytes(32).toString("hex"),
      password = randomBytes(24).toString("hex");
    const cloud = await rpcWorker({
      origin: f.env.SUPABASE_URL!,
      rpc: f.env.SUPABASE_IDENTITY_FUNCTION!,
      apiKey: f.env.SUPABASE_SECRET_KEY!,
      folder,
      application: {
        entry: resolve("apps/worker/src/entry-supabase.ts"),
        setupSecret: setup,
        dataEncryptionKey: randomBytes(32).toString("hex"),
        vars: {
          DATABASE_PROVIDER: "postgres",
          DATABASE_WRITE_BUDGET_MODE: "off",
          POSTGRES_FEATURE_SET: "identity-preview",
          POSTGRES_OPTIONS_JSON: '{"transport":"supabase_rpc"}',
          AUTH_EMAIL_PASSWORD_ENABLED: "true",
          AUTH_GITHUB_ENABLED: "true",
          AUTH_CONFIG_REVISION: "1",
        },
      },
    });
    const api = (
      path: string,
      method = "GET",
      body?: unknown,
      headers: Record<string, string> = {},
    ) => {
      t.diagnostic(method + " " + path);
      return cloud.api("/api/v1" + path, method, body, headers);
    };

    try {
      let ready = await api("/system/status").catch(
        () => new Response(null, { status: 503 }),
      );
      for (let i = 0; i < 20 && ready.status !== 200; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        ready = await api("/system/status").catch(
          () => new Response(null, { status: 503 }),
        );
      }
      assert.equal(ready.status, 200);
      const setupBody = {
        siteName: "Groups RPC",
        ownerName: "Owner",
        ownerEmail: "groups-cloud@example.invalid",
      };
      let r = await api("/setup", "POST", setupBody, {
        Authorization: "Bearer " + setup,
        "Idempotency-Key": "group-cloud-setup-original",
      });
      assert.equal(r.status, 201);
      r = await api("/auth/password/bootstrap", "POST", {
        email: setupBody.ownerEmail,
        password,
        setup_secret: setup,
      });
      assert.equal(r.status, 200);
      const cookie = r.headers.get("set-cookie")!.split(";")[0],
        headers = {
          Cookie: cookie,
          "Idempotency-Key": "group-cloud-create-original",
        };
      r = await api("/members", "GET", undefined, { Cookie: cookie });
      assert.equal(r.status, 200, await r.clone().text());
      const member = (await r.json()).items[0];
      assert.deepEqual(Object.keys(member).sort(), [
        "avatar_hash",
        "bio",
        "display_name",
        "groups",
        "id",
        "role",
        "visible_share_count",
      ]);
      r = await api(`/members/${member.id}`, "GET", undefined, {
        Cookie: cookie,
      });
      assert.equal(r.status, 200);
      assert.deepEqual(await r.json(), member);
      r = await api("/groups", "POST", { name: "Cloud friends" }, headers);
      assert.equal(r.status, 201, await r.clone().text());
      const group = await r.json();
      r = await api("/groups", "POST", { name: "Cloud friends" }, headers);
      assert.equal(r.status, 201);
      assert.deepEqual(await r.json(), group);
      r = await api("/groups", "GET", undefined, { Cookie: cookie });
      assert.equal(r.status, 200);
      assert.deepEqual((await r.json()).items, [group]);
      r = await api("/groups", "POST", { name: "Changed" }, headers);
      assert.equal(r.status, 409);
      const proposed = {
        name: "Cloud renamed",
        status: "active",
        member_ids: [],
      };
      r = await api(`/groups/${group.id}/preview`, "POST", proposed, {
        Cookie: cookie,
        "If-Match": '"1"',
      });
      assert.equal(r.status, 200, await r.clone().text());
      const preview = await r.json();
      r = await api(
        `/groups/${group.id}`,
        "PATCH",
        { ...proposed, preview_token: preview.preview_token },
        { Cookie: cookie, "If-Match": '"1"' },
      );
      assert.equal(r.status, 200);
      r = await api(
        `/groups/${group.id}/preview`,
        "POST",
        { action: "delete" },
        { Cookie: cookie, "If-Match": '"2"' },
      );
      assert.equal(r.status, 200);
      const deletion = await r.json();
      r = await api(
        `/groups/${group.id}`,
        "DELETE",
        { action: "delete", preview_token: deletion.preview_token },
        { Cookie: cookie, "If-Match": '"2"' },
      );
      assert.equal(r.status, 200);
      r = await api("/auth/logout", "POST", {}, { Cookie: cookie });
      assert.equal(r.status, 200);
      r = await api("/groups", "GET", undefined, { Cookie: cookie });
      assert.equal(r.status, 401);
      t.diagnostic(
        "Group catalog API replay, privacy projection and revoked session passed; source APIs remain unavailable.",
      );
    } finally {
      await cloud.dispose();
    }
  },
);
