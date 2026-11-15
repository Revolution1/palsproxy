import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { noticeInputSchema, keyCreateSchema } from "@palsproxy/contracts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { NoticesService } from "../../src/services/notices.ts";
import { CredentialService } from "../../src/services/credentials.ts";
import type { Principal } from "../../src/services/principal.ts";
export async function noticeContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const f = await identityDatabase(t, provider),
    env = f.env;
  env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  env.POSTGRES_FEATURE_SET = "identity-preview";
  await initialize(
    instanceStore(env),
    {
      siteName: "Notices parity",
      ownerName: "Owner",
      ownerEmail: "notices-owner@example.invalid",
    },
    "notices-setup-original",
  );
  const auth = await AuthService.create(env),
    raw = await auth.bootstrap(
      "notices-owner@example.invalid",
      "notices-contract-long-password",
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
    svc = new NoticesService(env, p);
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
  const hash = await digest("notice-alice-invite");
  await f.invite("notice-alice-invite", hash, p.id, now);
  const aliceId = await authStore(env).bindGithub(
    {
      state_hash: "state",
      verifier_hash: "verifier",
      invitation_hash: hash,
      bootstrap_member_id: null,
      policy_epoch: auth.policy.github_epoch,
      expires_at: now + 60,
    },
    "notices-alice",
    "notices-alice@example.invalid",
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
    },
    reader = new NoticesService(env, alice);
  const input = noticeInputSchema.parse({
    title: "Maintenance",
    body: "Plain text <script>untrusted()</script>",
    audience: "all",
    group_ids: [],
  });
  await assert.rejects(
    async () => reader.create(input, "notice-member-forbidden"),
    {
      code: "forbidden",
    },
  );
  await assert.rejects(reader.list("", true), { code: "forbidden" });
  const command = "notice-create-original",
    created = await Promise.all([
      svc.create(input, command),
      svc.create(input, command),
    ]);
  assert.deepEqual(created[0], created[1]);
  const notice = created[0];
  assert.equal((await reader.list("", false)).items.length, 0);
  await assert.rejects(svc.create({ ...input, title: "Different" }, command), {
    code: "idempotency_conflict",
  });
  await svc.transition(notice.id, 1, true);
  const published = await reader.list("", false);
  assert.equal(published.items[0].body, input.body);
  assert.deepEqual(Object.keys(published.items[0]).sort(), [
    "body",
    "id",
    "published_at",
    "title",
  ]);
  await assert.rejects(
    svc.edit(notice.id, 2, { ...input, title: "Bad published edit" }),
    { code: "revision_conflict" },
  );
  await assert.rejects(svc.create(input, command), {
    code: "idempotency_unavailable",
  });
  await svc.transition(notice.id, 2, false);
  assert.equal((await reader.list("", false)).items.length, 0);
  await svc.edit(notice.id, 3, { ...input, title: "Updated draft" });
  await svc.transition(notice.id, 4, true);
  assert.equal((await reader.list("", false)).items[0].title, "Updated draft");
  const parallel = await Promise.all([
    svc.create({ ...input, title: "A" }, "notice-independent-command-a"),
    svc.create({ ...input, title: "B" }, "notice-independent-command-b"),
  ]);
  assert.notEqual(parallel[0].id, parallel[1].id);
  assert.equal(
    (await svc.create({ ...input, title: "A" }, "notice-independent-command-a"))
      .id,
    parallel[0].id,
  );
  const revisions = await Promise.allSettled([
    f.scoped((e) =>
      new NoticesService(e, p).edit(parallel[0].id, 1, {
        ...input,
        title: "Edit A",
      }),
    ),
    f.scoped((e) =>
      new NoticesService(e, p).edit(parallel[0].id, 1, {
        ...input,
        title: "Edit B",
      }),
    ),
  ]);
  assert.equal(revisions.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    (revisions.find((r) => r.status === "rejected") as PromiseRejectedResult)
      .reason.code,
    "revision_conflict",
  );
  const groupId = crypto.randomUUID();
  await query(
    "INSERT INTO member_groups(id,name,created_by,created_at) VALUES(?,?,?,?)",
    "INSERT INTO member_groups(id,name,created_by,created_at) VALUES($1,$2,$3,$4)",
    [groupId, "Notice audience", p.id, new Date().toISOString()],
  );
  await query(
    "INSERT INTO member_group_members(group_id,member_id) VALUES(?,?)",
    "INSERT INTO member_group_members(group_id,member_id) VALUES($1,$2)",
    [groupId, aliceId],
  );
  const groupedInput = noticeInputSchema.parse({
      ...input,
      title: "Group notice",
      audience: "groups",
      group_ids: [groupId],
    }),
    grouped = await svc.create(groupedInput, "notice-group-original");
  await svc.transition(grouped.id, 1, true);
  assert.equal(
    (await reader.list("", false)).items.some((n) => n.id === grouped.id),
    true,
  );
  assert.equal(
    (await svc.list("", false)).items.some((n) => n.id === grouped.id),
    false,
  );
  assert.equal((await svc.list(grouped.id, false)).items.length, 0);
  await query(
    "DELETE FROM member_group_members WHERE group_id=? AND member_id=?",
    "DELETE FROM member_group_members WHERE group_id=$1 AND member_id=$2",
    [groupId, aliceId],
  );
  assert.equal(
    (await reader.list("", false)).items.some((n) => n.id === grouped.id),
    false,
  );
  await svc.transition(grouped.id, 2, false);
  await query(
    "UPDATE member_groups SET status='archived' WHERE id=?",
    "UPDATE member_groups SET status='archived' WHERE id=$1",
    [groupId],
  );
  await assert.rejects(svc.transition(grouped.id, 3, true), {
    code: "revision_conflict",
  });
  await assert.rejects(
    svc.create({ ...groupedInput, title: "Archived" }, "notice-archived-group"),
    { code: "revision_conflict" },
  );
  const keyInput = keyCreateSchema.parse({
    name: "Notice reader key",
    scopes: ["notices:read"],
    resource_policy: {
      groups: { existing_ids: [], allow_create: false },
      members: { existing_ids: [] },
    },
    expires_in_days: 1,
  });
  const key = await new CredentialService(env, alice).createKey(
      keyInput,
      "notice-reader-key-original",
    ),
    kp: Principal = {
      ...alice,
      kind: "key",
      hash: await digest(key.token),
      key_id: key.key.id,
      created_at: key.key.created_at,
      scopes: keyInput.scopes,
      policy: keyInput.resource_policy,
    },
    cached = new NoticesService(env, kp);
  assert.ok(
    (await cached.list("", false)).items.some((n) => n.id === notice.id),
  );
  await assert.rejects(cached.list("", true), { code: "forbidden" });
  await query(
    "UPDATE api_keys SET scopes=? WHERE id=?",
    "UPDATE api_keys SET scopes=$1 WHERE id=$2",
    [JSON.stringify(["profile:write"]), key.key.id],
  );
  await assert.rejects(cached.list("", false), { code: "forbidden" });
  const rows = Array.from({ length: 55 }, () => ({
    id: crypto.randomUUID(),
    title: "Page",
    body: "Fixture",
    audience: "all",
    group_ids: [],
    status: "draft",
    created_by: p.id,
    created_at: now,
    updated_at: now,
  }));
  await query(
    "INSERT INTO notices(id,title,body,audience,group_ids,status,created_by,created_at,updated_at) SELECT json_extract(value,'$.id'),json_extract(value,'$.title'),json_extract(value,'$.body'),json_extract(value,'$.audience'),json_extract(value,'$.group_ids'),json_extract(value,'$.status'),json_extract(value,'$.created_by'),json_extract(value,'$.created_at'),json_extract(value,'$.updated_at') FROM json_each(?)",
    "INSERT INTO notices(id,title,body,audience,group_ids,status,created_by,created_at,updated_at) SELECT id,title,body,audience,group_ids,status,created_by,created_at,updated_at FROM jsonb_to_recordset($1::jsonb) x(id TEXT,title TEXT,body TEXT,audience TEXT,group_ids JSONB,status TEXT,created_by TEXT,created_at BIGINT,updated_at BIGINT)",
    [JSON.stringify(rows)],
  );
  const first = await svc.list("", true);
  assert.equal(first.items.length, 50);
  assert.ok(first.next_cursor);
  const next = await svc.list(first.next_cursor!, true);
  assert.equal(first.items.length + next.items.length, 59);
  assert.equal(
    new Set([...first.items, ...next.items].map((n) => n.id)).size,
    59,
  );
  await auth.logout(raw);
  await assert.rejects(svc.list("", true), { code: "forbidden" });
}
