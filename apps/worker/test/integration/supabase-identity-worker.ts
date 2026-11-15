import { encode } from "fast-png";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { identityDatabase } from "../fixtures/identity-database.ts";
import { rpcWorker } from "../fixtures/supabase-rpc-worker.ts";
import {
  systemStatusSchema,
  sessionResponseSchema,
  capabilitiesSchema,
} from "@palsproxy/contracts";
test(
  "real Workers product API runs the Supabase identity backend without Hyperdrive",
  { timeout: 240000 },
  async (t) => {
    assert.equal(
      process.env.PALSPROXY_TEST_RPC_WORKER,
      "1",
      "Explicit isolated cloud testing opt-in required",
    );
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
    ) => cloud.api("/api/v1" + path, method, body, headers);
    try {
      let r = await api("/system/status");
      const readyDeadline = Date.now() + 45000;
      while (r.status !== 200 && Date.now() < readyDeadline) {
        const code = await r
          .clone()
          .json()
          .then((v) => v.error?.code)
          .catch(() => undefined);
        t.diagnostic(
          "Read-only readiness " +
            JSON.stringify({
              status: r.status,
              contentType: r.headers.get("content-type"),
              code,
            }),
        );
        await new Promise((resolve) => setTimeout(resolve, 1500));
        r = await api("/system/status");
      }
      t.diagnostic(
        "Cloud system status " +
          JSON.stringify({
            status: r.status,
            contentType: r.headers.get("content-type"),
          }),
      );
      assert.equal(r.status, 200);
      assert.equal(systemStatusSchema.parse(await r.json()).initialized, false);
      const body = {
          siteName: "RPC identity cloud",
          ownerName: "Owner",
          ownerEmail: "rpc-owner@example.invalid",
        },
        headers = {
          Authorization: "Bearer " + setup,
          "Idempotency-Key": "rpc-cloud-setup-original",
        };
      r = await api("/setup", "POST", body, headers);
      assert.equal(r.status, 201);
      r = await api("/setup", "POST", body, headers);
      assert.equal(r.status, 200);
      r = await api("/auth/password/bootstrap", "POST", {
        email: body.ownerEmail,
        password,
        setup_secret: setup,
      });
      t.diagnostic("Cloud bootstrap status " + r.status);
      assert.equal(r.status, 200);
      const cookie = r.headers.get("set-cookie")!.split(";")[0];
      r = await api("/auth/session", "GET", undefined, { Cookie: cookie });
      assert.equal(
        sessionResponseSchema.parse(await r.json()).session?.member.role,
        "owner",
      );
      r = await api("/auth/password/login", "POST", {
        email: body.ownerEmail,
        password,
      });
      assert.equal(r.status, 200);
      const otherCookie = r.headers.get("set-cookie")!.split(";")[0];
      r = await api("/auth/sessions", "GET", undefined, { Cookie: cookie });
      assert.equal(r.status, 200);
      assert.equal((await r.json()).other_sessions, 1);
      const revokeHeaders = {
        Cookie: cookie,
        "Idempotency-Key": "cloud-revoke-others-original",
      };
      r = await api("/auth/sessions/revoke-others", "POST", {}, revokeHeaders);
      assert.equal(r.status, 200);
      assert.equal((await r.json()).revoked_count, 1);
      r = await api("/auth/sessions/revoke-others", "POST", {}, revokeHeaders);
      assert.equal((await r.json()).revoked_count, 1);
      r = await api("/auth/session", "GET", undefined, { Cookie: otherCookie });
      assert.equal(sessionResponseSchema.parse(await r.json()).session, null);
      r = await api("/admin/access", "GET", undefined, { Cookie: cookie });
      assert.equal(r.status, 200);
      const policy = await r.json();
      const { revision, member_count, environment, ...input } = policy;
      r = await api(
        "/admin/access",
        "PATCH",
        { ...input, invitation_days: 5 },
        { Cookie: cookie, "If-Match": '"' + revision + '"' },
      );
      assert.equal(r.status, 200);
      r = await api(
        "/admin/access",
        "PATCH",
        { ...input, password_allowed: false, github_allowed: false },
        { Cookie: cookie, "If-Match": '"' + (revision + 1) + '"' },
      );
      assert.equal(r.status, 409);
      t.diagnostic(
        "Cloud session list/revoke replay and access policy lockout protection passed.",
      );
      const inviteHeaders = {
        Cookie: cookie,
        "Idempotency-Key": "cloud-invite-original",
      };
      r = await api(
        "/invitations",
        "POST",
        { email: "cloud-invitee@example.invalid" },
        inviteHeaders,
      );
      assert.equal(r.status, 201);
      const invitation = await r.json();
      r = await api(
        "/invitations",
        "POST",
        { email: "cloud-invitee@example.invalid" },
        inviteHeaders,
      );
      assert.equal(r.status, 201);
      const replay = await r.json();
      assert.equal(replay.id, invitation.id);
      assert.ok(replay.url === invitation.url);
      r = await api(
        "/invitations/" + invitation.id + "/reveal",
        "POST",
        {},
        { Cookie: cookie },
      );
      assert.equal(r.status, 200);
      assert.ok((await r.json()).url === invitation.url);
      r = await api("/invitations", "GET", undefined, { Cookie: cookie });
      assert.equal(r.status, 200);
      const listing = await r.json();
      assert.equal(listing.items.length, 1);
      assert.ok(!JSON.stringify(listing).includes("invite="));
      r = await api(
        "/invitations/" + invitation.id + "/revoke",
        "POST",
        {},
        { Cookie: cookie },
      );
      assert.equal(r.status, 200);
      r = await api(
        "/invitations/" + invitation.id + "/reveal",
        "POST",
        {},
        { Cookie: cookie },
      );
      assert.equal(r.status, 409);
      r = await api("/me/access", "GET", undefined, { Cookie: cookie });
      assert.equal(r.status, 200);
      assert.equal((await r.json()).can_invite, true);
      t.diagnostic(
        "Cloud invitation create/replay/list/reveal/revoke and personal access passed.",
      );
      const image = Buffer.from(
        encode({
          width: 1,
          height: 1,
          channels: 4,
          depth: 8,
          data: new Uint8Array([0, 128, 255, 255]),
        }),
      ).toString("base64");
      r = await api(
        "/me",
        "PATCH",
        {
          display_name: "Cloud owner",
          bio: "Cloud profile",
          avatar_png: image,
        },
        { Cookie: cookie },
      );
      assert.equal(r.status, 200);
      r = await api("/auth/session", "GET", undefined, { Cookie: cookie });
      const current = sessionResponseSchema.parse(await r.json()).session!;
      assert.equal(current.member.bio, "Cloud profile");
      assert.ok(current.member.avatar_hash);
      r = await api(
        "/members/" +
          current.member.id +
          "/avatar/" +
          current.member.avatar_hash,
        "GET",
        undefined,
        { Cookie: cookie },
      );
      assert.equal(r.status, 200);
      assert.equal(r.headers.get("content-type"), "image/png");
      r = await api("/admin/members?role=owner&q=Cloud", "GET", undefined, {
        Cookie: cookie,
      });
      assert.equal(r.status, 200);
      assert.equal((await r.json()).items.length, 1);
      r = await api("/admin/members/" + current.member.id, "GET", undefined, {
        Cookie: cookie,
      });
      assert.equal(r.status, 200);
      const detail = await r.json();
      assert.equal(detail.last_active_owner, true);
      r = await api(
        "/admin/members/" + current.member.id,
        "PATCH",
        { role: "owner", status: "suspended" },
        { Cookie: cookie, "If-Match": '"' + detail.revision + '"' },
      );
      assert.equal(r.status, 409);
      r = await api(
        "/me",
        "PATCH",
        { display_name: "Cloud owner", avatar_png: null },
        { Cookie: cookie },
      );
      assert.equal(r.status, 200);
      r = await api(
        "/members/" +
          current.member.id +
          "/avatar/" +
          current.member.avatar_hash,
        "GET",
        undefined,
        { Cookie: cookie },
      );
      assert.equal(r.status, 404);
      t.diagnostic(
        "Cloud managed-member read/owner protection and profile/avatar lifecycle passed.",
      );
      const noticeInput = {
        title: "Cloud maintenance",
        body: "Plain text announcement",
        audience: "all",
        group_ids: [],
      };
      const noticeHeaders = {
        Cookie: cookie,
        "Idempotency-Key": "cloud-notice-original",
      };
      r = await api("/admin/notices", "POST", noticeInput, noticeHeaders);
      assert.equal(r.status, 201);
      const notice = await r.json();
      assert.equal(notice.status, "draft");
      r = await api("/admin/notices", "POST", noticeInput, noticeHeaders);
      assert.equal(r.status, 201);
      assert.equal((await r.json()).id, notice.id);
      r = await api("/notices", "GET", undefined, { Cookie: cookie });
      assert.equal(r.status, 200);
      assert.equal((await r.json()).items.length, 0);
      r = await api(
        "/admin/notices/" + notice.id + "/publish",
        "POST",
        {},
        { Cookie: cookie, "If-Match": '"1"' },
      );
      assert.equal(r.status, 200);
      r = await api("/notices", "GET", undefined, { Cookie: cookie });
      assert.equal(r.status, 200);
      const published = await r.json();
      assert.equal(published.items[0].body, noticeInput.body);
      assert.equal(published.items[0].created_by, undefined);
      assert.equal(published.items[0].group_ids, undefined);
      r = await api(
        "/admin/notices/" + notice.id,
        "PATCH",
        { ...noticeInput, title: "Forbidden edit" },
        { Cookie: cookie, "If-Match": '"2"' },
      );
      assert.equal(r.status, 409);
      r = await api("/admin/notices", "POST", noticeInput, noticeHeaders);
      assert.equal(r.status, 409);
      assert.equal((await r.json()).error.code, "idempotency_unavailable");
      r = await api(
        "/admin/notices/" + notice.id + "/withdraw",
        "POST",
        {},
        { Cookie: cookie, "If-Match": '"2"' },
      );
      assert.equal(r.status, 200);
      r = await api("/notices", "GET", undefined, { Cookie: cookie });
      assert.equal((await r.json()).items.length, 0);
      r = await api(
        "/admin/notices/" + notice.id,
        "PATCH",
        { ...noticeInput, title: "Updated announcement" },
        { Cookie: cookie, "If-Match": '"3"' },
      );
      assert.equal(r.status, 200);
      t.diagnostic(
        "Cloud notice create/replay, publication, safe fields, immutable publication and withdrawal passed.",
      );
      r = await api("/admin/site", "GET", undefined, { Cookie: cookie });
      assert.equal(r.status, 200);
      const site = await r.json();
      r = await api(
        "/admin/site",
        "PATCH",
        {
          site_name: "Cloud credentials",
          description: "Private circle",
          help_url: "https://example.invalid/help",
          default_language: "en",
          timezone: "UTC",
        },
        { Cookie: cookie, "If-Match": '"' + site.revision + '"' },
      );
      assert.equal(r.status, 200);
      const keyInput = {
        name: "Cloud governance key",
        scopes: ["site:manage"],
        resource_policy: {
          groups: { existing_ids: [], allow_create: false },
          members: { existing_ids: [] },
        },
        expires_in_days: 1,
      };
      const keyHeaders = {
        Cookie: cookie,
        "Idempotency-Key": "cloud-api-key-original",
      };
      r = await api("/api-keys", "POST", keyInput, keyHeaders);
      assert.equal(r.status, 201);
      const keyCreateRequestId = r.headers.get("X-Request-Id");
      const createdKey = await r.json();
      r = await api("/api-keys", "POST", keyInput, keyHeaders);
      assert.equal(r.status, 201);
      assert.deepEqual(await r.json(), createdKey);
      const keyAuth = { Authorization: "Bearer " + createdKey.token };
      r = await api("/admin/site", "GET", undefined, keyAuth);
      assert.equal(r.status, 200);
      assert.equal((await r.json()).site_name, "Cloud credentials");
      r = await api("/admin/access", "GET", undefined, keyAuth);
      assert.equal(r.status, 200);
      const accessViaKey = await r.json();
      const {
        revision: keyPolicyRevision,
        member_count: _members,
        environment: _env,
        ...keyPolicyInput
      } = accessViaKey;
      r = await api(
        "/admin/access",
        "PATCH",
        { ...keyPolicyInput, invitation_days: 6 },
        { ...keyAuth, "If-Match": '"' + keyPolicyRevision + '"' },
      );
      assert.equal(r.status, 200);
      r = await api("/api-keys", "GET", undefined, keyAuth);
      assert.equal(r.status, 403);
      r = await api("/admin/members", "GET", undefined, keyAuth);
      assert.equal(r.status, 403);
      r = await api("/api-keys", "GET", undefined, { Cookie: cookie });
      assert.equal(r.status, 200);
      const keyList = await r.json();
      assert.equal(keyList.items.length, 1);
      assert.ok(keyList.items[0].last_used_at);
      assert.equal(keyList.items[0].token, undefined);
      r = await api(
        "/admin/audit?object=api_key&resource_id=" + createdKey.key.id,
        "GET",
        undefined,
        { Cookie: cookie },
      );
      assert.equal(r.status, 200);
      assert.match(r.headers.get("Cache-Control")!, /no-store/);
      const keyAudit = await r.json();
      assert.equal(keyAudit.items.length, 1);
      assert.equal(keyAudit.items[0].action, "api_key.created");
      assert.equal(keyAudit.items[0].request_id, keyCreateRequestId);
      assert.equal(keyAudit.items[0].target, null);
      r = await api(
        "/admin/audit?object=api_key&resource_id=" + createdKey.key.id,
        "GET",
        undefined,
        keyAuth,
      );
      assert.equal(r.status, 200);
      r = await api("/activity", "GET", undefined, keyAuth);
      assert.equal(r.status, 403);
      r = await api(
        "/activity?object=api_key&resource_id=" + createdKey.key.id,
        "GET",
        undefined,
        { Cookie: cookie },
      );
      assert.equal(r.status, 200);
      const keyActivity = await r.json();
      assert.equal(keyActivity.items[0].target.kind, "api_key");
      assert.equal(keyActivity.items[0].target.id, createdKey.key.id);
      t.diagnostic(
        "Cloud audit request correlation, one event per creation, scoped audit and private activity target passed.",
      );
      r = await api(
        "/api-keys/" + createdKey.key.id + "/revoke",
        "POST",
        {},
        { Cookie: cookie },
      );
      assert.equal(r.status, 200);
      r = await api("/admin/site", "GET", undefined, keyAuth);
      assert.equal(r.status, 401);
      r = await api("/api-keys", "POST", keyInput, keyHeaders);
      assert.equal(r.status, 409);
      assert.equal((await r.json()).error.code, "idempotency_unavailable");
      t.diagnostic(
        "Cloud site settings, encrypted key replay, scoped authorization, use metadata and revocation passed.",
      );
      r = await api("/capabilities");
      const cap = capabilitiesSchema.parse(await r.json());
      assert.equal(cap.authentication.api_keys, true);
      r = await api("/sources", "GET", undefined, { Cookie: cookie });
      assert.equal(r.status, 200);
      assert.deepEqual((await r.json()).items, []);
      r = await api("/auth/logout", "POST", {}, { Cookie: cookie });
      assert.equal(r.status, 200);
      r = await api("/auth/session", "GET", undefined, { Cookie: cookie });
      assert.equal(sessionResponseSchema.parse(await r.json()).session, null);
      assert.equal(await f.count("members"), 1);
      assert.equal(await f.count("password_credentials"), 1);
      t.diagnostic(
        "Formal initialization, replay, password/session and logout APIs passed in real Workers with HTTP-only Supabase RPC.",
      );
    } finally {
      await cloud.dispose();
    }
  },
);
