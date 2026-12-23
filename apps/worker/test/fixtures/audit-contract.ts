import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { AdminAuditService } from "../../src/services/admin-audit.ts";
import { ActivityService } from "../../src/services/activity.ts";
import { CredentialService } from "../../src/services/credentials.ts";
import { MemberService } from "../../src/services/members.ts";
import { SiteService } from "../../src/services/site.ts";
import type { Principal } from "../../src/services/principal.ts";
import { deliverEgressAudit } from "../../src/repositories/egress-audit.ts";
import { keyCreateSchema } from "@palsproxy/contracts";
import app from "../../src/index.ts";
export async function auditContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const f = await identityDatabase(t, provider),
    env = f.env;
  env.DATA_ENCRYPTION_KEY = "c".repeat(64);
  env.POSTGRES_FEATURE_SET = "identity-preview";
  await initialize(
    instanceStore(env),
    {
      siteName: "Audit parity",
      ownerName: "Owner",
      ownerEmail: "audit-owner@example.invalid",
    },
    "audit-setup-original",
  );
  const auth = await AuthService.create(env),
    raw = await auth.bootstrap(
      "audit-owner@example.invalid",
      "audit-contract-long-password",
      env.SETUP_SECRET!,
    ),
    owner = (await auth.session(raw))!,
    now = Math.floor(Date.now() / 1000);
  const p: Principal = {
      id: owner.id,
      role: "owner",
      kind: "session",
      hash: await digest(raw),
      created_at: owner.created_at,
    },
    admin = new AdminAuditService(env, p),
    activity = new ActivityService(env, p);
  const query = async (
    sqlite: string,
    pg: string,
    args: (string | number)[] = [],
  ) => {
    if (env.PG) await env.PG.transaction((tx) => tx.query(pg, args));
    else
      await env
        .DB!.prepare(sqlite)
        .bind(...args)
        .run();
  };
  const hash = await digest("audit-alice-invite");
  await f.invite("audit-alice-invite", hash, p.id, now);
  const aliceId = await authStore(env).bindGithub(
    {
      state_hash: "state",
      verifier_hash: "verifier",
      invitation_hash: hash,
      bootstrap_member_id: null,
      policy_epoch: auth.policy.github_epoch,
      expires_at: now + 60,
    },
    "audit-alice",
    "audit-alice@example.invalid",
    "Alice",
    now,
  );
  const token = "a".repeat(64);
  await authStore(env).issue(
    await digest(token),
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
    hash: await digest(token),
    created_at: now,
  };
  await assert.rejects(new AdminAuditService(env, alice).list({}), {
    code: "forbidden",
  });
  const resource = crypto.randomUUID(),
    events = Array.from({ length: 55 }, (_, i) => ({
      id: crypto.randomUUID(),
      actor_id: p.id,
      action: "source.sync_failed",
      resource_id: resource,
      created_at: new Date(Date.UTC(2026, 10, 1, 0, 0, i)).toISOString(),
      error_code: "upstream_unavailable",
      request_id: "audit-request-original",
      task_id: crypto.randomUUID(),
      resource_revision: 3,
    }));
  const foreign = { ...events[0], id: crypto.randomUUID(), actor_id: aliceId };
  await query(
    "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,error_code,request_id,task_id,resource_revision) SELECT json_extract(value,'$.id'),json_extract(value,'$.actor_id'),json_extract(value,'$.action'),json_extract(value,'$.resource_id'),json_extract(value,'$.created_at'),json_extract(value,'$.error_code'),json_extract(value,'$.request_id'),json_extract(value,'$.task_id'),json_extract(value,'$.resource_revision') FROM json_each(?)",
    "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,error_code,request_id,task_id,resource_revision) SELECT id,actor_id,action,resource_id,created_at,error_code,request_id,task_id,resource_revision FROM jsonb_to_recordset($1::jsonb) x(id TEXT,actor_id TEXT,action TEXT,resource_id TEXT,created_at TEXT,error_code TEXT,request_id TEXT,task_id TEXT,resource_revision INTEGER)",
    [JSON.stringify([...events, foreign])],
  );
  const filters = {
    object: "source",
    actor_id: p.id,
    result: "failed",
    resource_id: resource,
  };
  const first = await admin.list(filters);
  assert.equal(first.items.length, 50);
  assert.ok(first.next_cursor);
  assert.ok(
    first.items.every(
      (e) =>
        e.actor_name === "Owner" &&
        e.target === null &&
        e.error_code === "upstream_unavailable" &&
        e.resource_revision === 3 &&
        e.request_id === "audit-request-original",
    ),
  );
  const own = { resource_id: resource, result: "failed" };
  assert.equal((await activity.list(own)).items.length, 50);
  assert.equal(
    (await activity.list({ ...own, cursor: first.next_cursor! })).items.length,
    5,
  );
  assert.deepEqual(
    (await activity.list({ ...own, result: "succeeded" })).items,
    [],
  );
  const second = await admin.list({ ...filters, cursor: first.next_cursor! });
  assert.equal(second.items.length, 5);
  assert.equal(
    new Set([...first.items, ...second.items].map((e) => e.id)).size,
    55,
  );
  assert.equal(
    (await activity.list({ resource_id: resource })).items.length,
    50,
  );
  assert.equal(
    (await activity.list({ resource_id: resource, cursor: foreign.id })).items
      .length,
    0,
  );
  assert.equal(
    (await new ActivityService(env, alice).list({ resource_id: resource }))
      .items.length,
    1,
  );
  assert.equal(
    (
      await admin.list({
        ...filters,
        from: "2026-11-01T00:00:10Z",
        to: "2026-11-01T00:00:11Z",
      })
    ).items.length,
    1,
  );
  const invalidFilters: Record<string, string>[] = [
    { cursor: "nope" },
    { result: "nope" },
    { from: "2026-11-02T00:00:00Z", to: "2026-11-01T00:00:00Z" },
    { secret: "nope" },
  ];
  for (const invalid of invalidFilters)
    await assert.rejects(admin.list(invalid), { code: "invalid_input" });
  // Server and node names are only available while the owner can open them.
  const machineId = crypto.randomUUID(),
    nodeId = crypto.randomUUID();
  const at = "2026-10-31T01:00:00.000Z";
  await query(
    "INSERT INTO machines(id,owner_id,name,created_at) VALUES(?,?,?,?)",
    "INSERT INTO machines(id,owner_id,name,created_at) VALUES($1,$2,$3,$4)",
    [machineId, p.id, "Server", at],
  );
  await query(
    "INSERT INTO node_instances(id,machine_id,name,protocol,created_at) VALUES(?,?,?,?,?)",
    "INSERT INTO node_instances(id,machine_id,name,protocol,created_at) VALUES($1,$2,$3,$4,$5)",
    [nodeId, machineId, "Node", "trojan", at],
  );
  const other = new ActivityService(env, alice);
  for (const [resource_id, action, name] of [
    [machineId, "machine.created", "Server"],
    [nodeId, "node.paused", "Node"],
  ]) {
    for (const actor of [p, alice])
      await query(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) VALUES(?,?,?,?,?)",
        "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) VALUES($1,$2,$3,$4,$5)",
        [crypto.randomUUID(), actor.id, action, resource_id, at],
      );
    const event = (await activity.list({ resource_id })).items[0];
    assert.equal(event.target?.name, name);
    assert.equal(
      event.target?.parent_id,
      resource_id === nodeId ? machineId : null,
    );
    assert.equal((await other.list({ resource_id })).items[0].target, null);
  }
  await query(
    "UPDATE machines SET deleted_at=? WHERE id=?",
    "UPDATE machines SET deleted_at=$1 WHERE id=$2",
    [at, machineId],
  );
  for (const resource_id of [machineId, nodeId])
    assert.equal((await activity.list({ resource_id })).items[0].target, null);
  // SQL-generated seconds and service-generated milliseconds share chronological cursor order.
  const mixed = crypto.randomUUID(),
    secId = crypto.randomUUID(),
    msId = crypto.randomUUID();
  for (const [id, at] of [
    [secId, "2026-11-02T00:00:00Z"],
    [msId, "2026-11-02T00:00:00.100Z"],
  ])
    await query(
      "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) VALUES(?,?,?,?,?)",
      "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) VALUES($1,$2,$3,$4,$5)",
      [id, p.id, "site.updated", mixed, at],
    );
  // D1's current producers always emit milliseconds; normalize the synthetic seconds row for its native format.
  if (provider === "d1")
    await query("UPDATE audit_events SET created_at=? WHERE id=?", "", [
      "2026-11-02T00:00:00.000Z",
      secId,
    ]);
  const mixedRows = await admin.list({ resource_id: mixed });
  assert.deepEqual(
    mixedRows.items.map((e) => e.id),
    [msId, secId],
  );
  assert.equal(
    (
      await admin.list({
        resource_id: mixed,
        from: "2026-11-02T00:00:00Z",
        to: "2026-11-02T00:00:00.100Z",
      })
    ).items.length,
    1,
  );
  const groupId = crypto.randomUUID();
  await query(
    "INSERT INTO member_groups(id,name,created_by,created_at) VALUES(?,?,?,?)",
    "INSERT INTO member_groups(id,name,created_by,created_at) VALUES($1,$2,$3,$4)",
    [groupId, "Audit group", p.id, new Date().toISOString()],
  );
  await query(
    "INSERT INTO member_group_members(group_id,member_id) VALUES(?,?)",
    "INSERT INTO member_group_members(group_id,member_id) VALUES($1,$2)",
    [groupId, aliceId],
  );
  await query(
    "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) VALUES(?,?,?,?,?)",
    "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) VALUES($1,$2,$3,$4,$5)",
    [
      crypto.randomUUID(),
      p.id,
      "group.updated",
      groupId,
      new Date().toISOString(),
    ],
  );
  const credentials = new CredentialService(env, p),
    input = keyCreateSchema.parse({
      name: "Owner audit key",

      expires_in_days: 1,
    });
  const key = await credentials.createKey(input, "audit-key-original");
  const kp: Principal = {
      id: p.id,
      role: "owner",
      kind: "key",
      hash: await digest(key.token),
      key_id: key.key.id,
      created_at: key.key.created_at,
    },
    cached = new ActivityService(env, kp),
    cachedMembers = new MemberService(env, kp);
  assert.equal(
    (await cached.list({ object: "group", resource_id: groupId })).items[0]
      .target?.name,
    "Audit group",
  );
  assert.equal(
    (await cachedMembers.members("", { group_id: groupId })).items.length,
    1,
  );
  assert.ok((await new AdminAuditService(env, kp).list({})).items.length);
  assert.equal(
    (await cached.list({ object: "api_key", resource_id: key.key.id })).items[0]
      .target?.name,
    key.key.name,
  );
  const siteKey = await credentials.createKey(
    keyCreateSchema.parse({
      ...input,
      name: "Audit manager key",
    }),
    "audit-manager-key-original",
  );
  const manager: Principal = {
    ...kp,
    hash: await digest(siteKey.token),
    key_id: siteKey.key.id,
  };
  assert.ok(
    (await new AdminAuditService(env, manager).list(filters)).items.length,
  );
  await credentials.revokeKey(siteKey.key.id);
  await assert.rejects(new AdminAuditService(env, manager).list({}), {
    code: "forbidden",
  });
  const api = (
    path: string,
    method = "GET",
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    app.request(
      env.APP_ORIGIN + "/api/v1" + path,
      {
        method,
        headers: {
          Cookie: "__Host-palsproxy_session=" + raw,
          ...(method !== "GET"
            ? { Origin: env.APP_ORIGIN!, "Content-Type": "application/json" }
            : {}),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      env,
    );
  const settings = await new SiteService(env, p).site();
  const write = await api(
    "/admin/site",
    "PATCH",
    { site_name: "Audited site" },
    { "If-Match": '"' + settings.revision + '"' },
  );
  assert.equal(write.status, 200);
  const read = await api("/admin/audit?object=site&resource_id=instance");
  assert.equal(read.status, 200);
  assert.match(read.headers.get("Cache-Control")!, /no-store/);
  assert.equal(
    (await read.json()).items[0].request_id,
    write.headers.get("X-Request-Id"),
  );
  const personal = await api("/activity?object=site&resource_id=instance");
  assert.equal(personal.status, 200);
  assert.equal((await personal.json()).items[0].target.name, "Audited site");
  const event = {
    id: crypto.randomUUID(), actor_id:p.id, request_id:crypto.randomUUID(),
    action:"egress.add", resource_id:crypto.randomUUID(), created_at:new Date().toISOString(),
    egress_change:{name:"Test proxy",before:null,after:{priority:1,paired:false,enabled:true}},
  };
  await deliverEgressAudit(env,event);
  await deliverEgressAudit(env,event);
  const history=await admin.list({object:"egress",resource_id:event.resource_id,actor_id:p.id});
  assert.equal(history.items.length,1);
  assert.deepEqual(history.items[0].egress_change,event.egress_change);
  assert.equal(history.items[0].request_id,event.request_id);
  assert.equal("egress_change" in (await activity.list({object:"egress"})).items[0],false);
  await credentials.revokeKey(key.key.id);
  await assert.rejects(cached.list({}), { code: "forbidden" });
  await auth.logout(raw);
  await assert.rejects(admin.list({}), { code: "forbidden" });
}
