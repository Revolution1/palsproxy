import test from "node:test";
import assert from "node:assert/strict";
import { identityDatabase } from "../fixtures/identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { installSupabaseIdentity } from "../../src/database/supabase-identity-install.ts";
import app from "../../src/index.ts";
import { SupabaseIdentity } from "../../src/adapters/supabase-identity.ts";

for (const dispatch of [false, true]) {
  test(`${dispatch ? "Supabase SQL dispatch" : "PostgreSQL"} member keys use current ownership, sharing and role`, async (t) => {
    const { env, invite } = await identityDatabase(t, "postgres");
    env.POSTGRES_FEATURE_SET = "identity-preview";
    env.DATA_ENCRYPTION_KEY = "d".repeat(64);
    env.APP_ORIGIN = "http://localhost";
    env.DISTRIBUTION_IP_MODE = "local";
    const db = env.PG!;
    let functionName: string | undefined;
    if (dispatch) {
      functionName =
        "palsproxy_identity_test_" +
        crypto.randomUUID().replaceAll("-", "").slice(0, 16) +
        "_v1";
      await installSupabaseIdentity(db, functionName);
      env.PG_IDENTITY_RPC = new SupabaseIdentity({
        origin: "https://abcdefghijklmnopqrst.supabase.co",
        key: "sb_secret_synthetic_local_sql_key",
        functionName,
        fetcher: async (_input, init) => {
          const request = JSON.parse(String(init?.body)) as {
            p_action: string;
            p_input: unknown;
            p_request_id?: string;
          };
          const row = await db.transaction((tx) =>
            tx.first<{ result: unknown }>(
              `SELECT public."${functionName}"($1,$2::jsonb,$3) AS result`,
              [
                request.p_action,
                JSON.stringify(request.p_input),
                request.p_request_id ?? null,
              ],
            ),
          );
          return Response.json(row!.result);
        },
      });
    }
    try {
      await initialize(
        instanceStore(env),
        {
          siteName: "Member keys",
          ownerName: "Owner",
          ownerEmail: "owner-key@example.invalid",
        },
        "member-key-setup",
      );
      const auth = await AuthService.create(env);
      const ownerSession = await auth.bootstrap(
        "owner-key@example.invalid",
        "member-key-test-long-password",
        env.SETUP_SECRET!,
      );
      const owner = (await auth.session(ownerSession))!;
      const now = Math.floor(Date.now() / 1000);
      async function member(name: string) {
        const invitation = crypto.randomUUID();
        const invitationHash = await digest(invitation);
        await invite(invitation, invitationHash, owner.id, now);
        const id = await authStore(env).bindGithub(
          {
            state_hash: crypto.randomUUID(),
            verifier_hash: crypto.randomUUID(),
            invitation_hash: invitationHash,
            bootstrap_member_id: null,
            policy_epoch: auth.policy.github_epoch,
            expires_at: now + 60,
          },
          name,
          name + "@example.invalid",
          name,
          now,
        );
        const session =
          crypto.randomUUID().replaceAll("-", "") +
          crypto.randomUUID().replaceAll("-", "");
        await authStore(env).issue(
          await digest(session),
          id,
          "github",
          auth.policy.github_epoch,
          0,
          now,
        );
        return { id, session };
      }
      const alice = await member("Alice");
      const bob = await member("Bob");
      async function request(
        path: string,
        identity: string,
        method = "GET",
        body?: unknown,
        revision?: number,
        expected = 200,
      ) {
        const response = await app.request(
          env.APP_ORIGIN + "/api/v1" + path,
          {
            method,
            headers: {
              Origin: env.APP_ORIGIN!,
              "Content-Type": "application/json",
              ...(/^p[epm]_/.test(identity)
                ? { Authorization: "Bearer " + identity }
                : { Cookie: "palsproxy_session=" + identity }),
              ...(revision === undefined
                ? {}
                : { "If-Match": '"' + revision + '"' }),
              ...(method === "GET"
                ? {}
                : { "Idempotency-Key": crypto.randomUUID() }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
          },
          env,
        );
        const data = (await response.json()) as Record<string, any>;
        assert.equal(
          response.status,
          expected,
          method + " " + path + " " + (data.error?.code ?? ""),
        );
        return data;
      }
      async function issue(session: string) {
        const created = await request(
          "/api-keys",
          session,
          "POST",
          { name: "Personal assistant", expires_in_days: 7 },
          undefined,
          201,
        );
        assert.equal(Object.hasOwn(created.key, "scopes"), false);
        assert.equal(Object.hasOwn(created.key, "resource_policy"), false);
        return created;
      }
      const a = await issue(alice.session);
      const b = await issue(bob.session);
      const admin = await issue(ownerSession);
      await request(
        "/api-keys",
        alice.session,
        "POST",
        {
          name: "Old scope request",
          expires_in_days: 7,
          ["scopes"]: ["site:manage"],
        },
        undefined,
        400,
      );
      const group = await request(
        "/groups",
        admin.token,
        "POST",
        { name: "Friends" },
        undefined,
        201,
      );
      await request(
        "/groups/" + group.id + "/members",
        admin.token,
        "PUT",
        { member_ids: [alice.id, bob.id] },
        group.revision,
      );
      assert(
        (await request("/groups", a.token)).items.some(
          (g: any) => g.id === group.id,
        ),
      );
      await request(
        "/groups",
        a.token,
        "POST",
        { name: "Denied group" },
        undefined,
        403,
      );
      await request(
        "/admin/members",
        a.token,
        "GET",
        undefined,
        undefined,
        403,
      );
      const bobBefore = await request("/admin/members/" + bob.id, admin.token);
      await request(
        "/admin/members/" + bob.id,
        admin.token,
        "PATCH",
        { role: "admin", status: "active" },
        bobBefore.revision,
      );
      assert.equal(
        (await request("/admin/site", b.token)).site_name,
        "Member keys",
      );
      const bobPromoted = await request(
        "/admin/members/" + bob.id,
        admin.token,
      );
      await request(
        "/admin/members/" + bob.id,
        admin.token,
        "PATCH",
        { role: "member", status: "active" },
        bobPromoted.revision,
      );
      await request("/admin/site", b.token, "GET", undefined, undefined, 403);
      const source = await request(
        "/sources",
        a.token,
        "POST",
        {
          name: "Personal source",
          kind: "manual",
          nodes: [
            {
              name: "Node",
              protocol: "ss",
              server: "example.invalid",
              port: 443,
              password: "synthetic-key-password",
              cipher: "aes-128-gcm",
            },
          ],
        },
        undefined,
        201,
      );
      assert.equal(
        (await request("/sources/" + source.id, a.token)).id,
        source.id,
      );
      await request(
        "/sources/" + source.id,
        b.token,
        "GET",
        undefined,
        undefined,
        404,
      );
      await request(
        "/sources/" + source.id,
        admin.token,
        "GET",
        undefined,
        undefined,
        404,
      );
      const proposal = {
        sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
        distribution: null,
      };
      const preview = await request(
        "/sources/" + source.id + "/sharing/preview",
        a.token,
        "POST",
        proposal,
      );
      await request(
        "/sources/" + source.id + "/sharing",
        a.token,
        "PUT",
        { ...preview.proposal, preview_token: preview.preview_token },
        preview.revision,
      );
      assert.equal(
        (await request("/sources/" + source.id, b.token)).id,
        source.id,
      );
      const updated = await request("/sources/" + source.id, a.token);
      await request(
        "/sources/" + source.id,
        a.token,
        "PATCH",
        {
          name: "Renamed source",
          sharing: updated.sharing,
          status: updated.status,
        },
        updated.revision,
      );
      const sharingCurrent = await request("/sources/" + source.id, a.token);
      const privatePreview = await request(
        "/sources/" + source.id + "/sharing/preview",
        a.token,
        "POST",
        {
          ...proposal,
          sharing: { ...proposal.sharing, visibility: "private" },
        },
      );
      await request(
        "/sources/" + source.id + "/sharing",
        a.token,
        "PUT",
        {
          ...privatePreview.proposal,
          preview_token: privatePreview.preview_token,
        },
        privatePreview.revision,
      );
      await request(
        "/sources/" + source.id,
        b.token,
        "GET",
        undefined,
        undefined,
        404,
      );
      assert(sharingCurrent.revision > source.revision);
      const machine = await request(
        "/machines",
        a.token,
        "POST",
        { name: "Personal server" },
        undefined,
        201,
      );
      const currentMachine = await request("/machines/" + machine.id, a.token);
      await request(
        "/machines/" + machine.id,
        a.token,
        "PUT",
        { name: "Renamed server" },
        currentMachine.revision,
      );
      assert(
        (await request("/machines", a.token)).items.some(
          (m: any) => m.id === machine.id,
        ),
      );
      await request(
        "/machines/" + machine.id,
        b.token,
        "GET",
        undefined,
        undefined,
        404,
      );
      const enrollment = await request(
        "/machines/" + machine.id + "/enrollment",
        a.token,
        "POST",
        {},
        (await request("/machines/" + machine.id, a.token)).revision,
      );
      await request("/agent/enroll", enrollment.token, "POST", {
        machine_token: "pm_" + (await digest("local-member-key-node")),
      });
      const node = await request(
        "/machines/" + machine.id + "/nodes",
        a.token,
        "POST",
        {
          name: "Personal node",
          settings: {
            protocol: "shadowsocks",
            listen: "127.0.0.1",
            port: 33442,
            server: "node.example.invalid",
            server_port: 33442,
            cipher: "aes-128-gcm",
          },
        },
        (await request("/machines/" + machine.id, a.token)).revision,
        201,
      );
      const nodesPath = "/machines/" + machine.id + "/nodes";
      assert.equal(
        (await request(nodesPath, a.token)).items[0].node_id,
        node.node_id,
      );
      assert.deepEqual(
        (await request(nodesPath + "?status=archived", a.token)).items,
        [],
      );
      await request(
        nodesPath + "/" + crypto.randomUUID() + "/archive-impact",
        a.token,
        "GET",
        undefined,
        undefined,
        404,
      );
      await request(
        nodesPath + "/" + crypto.randomUUID() + "/archive",
        a.token,
        "POST",
        { node_revision: 1 },
        node.machine_revision,
        409,
      );
      await request(
        nodesPath + "/" + node.node_id + "/archive",
        a.token,
        "POST",
        { node_revision: node.revision },
        node.machine_revision,
      );
      assert.deepEqual((await request(nodesPath, a.token)).items, []);
      assert.equal(
        (await request(nodesPath + "?status=archived", a.token)).items[0]
          .node_id,
        node.node_id,
      );
      const connection = await request(
        "/dns-connections",
        a.token,
        "POST",
        {
          name: "Personal DNS",
          provider: "cloudflare",
          zone_id: "a".repeat(32),
          zone_name: "example.invalid",
          names: ["node.example.invalid"],
          token: "synthetic-private-dns-token-123456",
        },
        undefined,
        201,
      );
      assert.equal(
        (await request("/dns-connections/" + connection.id, a.token)).id,
        connection.id,
      );
      await request(
        "/dns-connections/" + connection.id,
        b.token,
        "GET",
        undefined,
        undefined,
        404,
      );
      const activity = await request("/activity", a.token);
      assert(
        activity.items.some(
          (item: any) =>
            item.resource_id === source.id &&
            item.target?.name === "Renamed source",
        ),
      );
      await request("/admin/site", a.token, "GET", undefined, undefined, 403);
      assert.equal(
        (await request("/admin/site", admin.token)).site_name,
        "Member keys",
      );
      await request(
        "/api-keys/" + a.key.id + "/revoke",
        alice.session,
        "POST",
        {},
      );
      await request("/sources", a.token, "GET", undefined, undefined, 401);
      await request("/machines", a.token, "GET", undefined, undefined, 401);
      await request(
        "/dns-connections",
        a.token,
        "GET",
        undefined,
        undefined,
        401,
      );
      const replacement = await issue(alice.session);
      const memberDetail = await request(
        "/admin/members/" + alice.id,
        admin.token,
      );
      await request(
        "/admin/members/" + alice.id,
        admin.token,
        "PATCH",
        { role: "member", status: "suspended" },
        memberDetail.revision,
      );
      await request(
        "/sources",
        replacement.token,
        "GET",
        undefined,
        undefined,
        401,
      );
      await request("/members", b.token);
      await db.transaction((tx) =>
        tx.query("UPDATE api_keys SET expires_at=$1 WHERE id=$2", [
          now - 1,
          b.key.id,
        ]),
      );
      await request("/members", b.token, "GET", undefined, undefined, 401);
      const fields = await db.transaction((tx) =>
        tx.query<{ column_name: string }>(
          "SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='api_keys'",
        ),
      );
      assert(
        !fields.rows.some((f) =>
          ["scopes", "resource_policy"].includes(f.column_name),
        ),
      );
    } finally {
      if (functionName)
        await db.transaction((tx) =>
          tx.query(`DROP FUNCTION public."${functionName}"(text,jsonb,text)`),
        );
    }
  });
}
