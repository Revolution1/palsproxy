import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { keyCreateSchema } from "@palsproxy/contracts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore, authStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { CircleService } from "../../src/services/circle.ts";
import { CredentialService } from "../../src/services/credentials.ts";
import type { Principal } from "../../src/services/principal.ts";
export async function memberDirectoryContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const f = await identityDatabase(t, provider),
    env = f.env;
  env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  await initialize(
    instanceStore(env),
    {
      siteName: "Directory",
      ownerName: "Owner 100%_",
      ownerEmail: "directory@example.invalid",
    },
    "directory-contract-setup",
  );
  const auth = await AuthService.create(env),
    raw = await auth.bootstrap(
      "directory@example.invalid",
      "directory-contract-password",
      env.SETUP_SECRET!,
    ),
    session = (await auth.session(raw))!,
    now = Math.floor(Date.now() / 1000);
  const owner: Principal = {
    id: session.id,
    role: "owner",
    kind: "session",
    hash: await digest(raw),
    created_at: session.created_at,
  };
  const invitation = crypto.randomUUID(),
    hash = await digest(invitation);
  await f.invite(invitation, hash, owner.id, now);
  const aliceId = await authStore(env).bindGithub(
    {
      state_hash: "state",
      verifier_hash: "verifier",
      invitation_hash: hash,
      bootstrap_member_id: null,
      policy_epoch: auth.policy.github_epoch,
      expires_at: now + 60,
    },
    "directory-alice",
    "directory-alice@example.invalid",
    "Alice",
    now,
  );
  const aliceHash = await digest("directory-alice-session");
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
    },
    reader = new CircleService(env, alice),
    manager = new CircleService(env, owner);
  const group = await manager.createGroup("Friends", "directory-group-create");
  await manager.setGroupMembers(group.id, 1, [alice.id, owner.id]);
  const publicOwner = await reader.publicMember(owner.id);
  assert.deepEqual(Object.keys(publicOwner).sort(), [
    "avatar_hash",
    "bio",
    "display_name",
    "groups",
    "id",
    "role",
    "visible_share_count",
  ]);
  assert.equal(publicOwner.visible_share_count, 0);
  assert.equal(publicOwner.groups[0].id, group.id);
  assert.equal((await reader.members("", false, { q: "%_" })).items.length, 1);
  assert.equal(
    (await reader.members("", false, { group_id: group.id })).items.length,
    2,
  );
  const query = async (sqlite: string, pg: string, args: string[]) => {
    if (env.PG) await env.PG.transaction((tx) => tx.query(pg, args));
    else
      await env
        .DB!.prepare(sqlite)
        .bind(...args)
        .run();
  };
  const source = crypto.randomUUID(),
    snapshot = crypto.randomUUID(),
    sharing = JSON.stringify({
      visibility: "groups",
      groups: [{ id: group.id, member_ids: [alice.id] }],
      excluded_member_ids: [],
    });
  await query(
    "INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,snapshot_id,created_at) VALUES(?,?,'Private details','manual','groups',?,'{}',?,?)",
    "INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,snapshot_id,created_at) VALUES($1,$2,'Private details','manual','groups',$3::jsonb,'{}',$4,$5)",
    [source, owner.id, sharing, snapshot, new Date().toISOString()],
  );
  await query(
    "INSERT INTO source_snapshots(id,source_id,sealed_nodes,safe_nodes,created_at) VALUES(?,?,'synthetic-sealed','[]',?)",
    "INSERT INTO source_snapshots(id,source_id,sealed_nodes,safe_nodes,created_at) VALUES($1,$2,'synthetic-sealed','[]',$3)",
    [snapshot, source, new Date().toISOString()],
  );
  await query(
    "INSERT INTO source_group_grants(source_id,group_id,member_id) VALUES(?,?,?)",
    "INSERT INTO source_group_grants(source_id,group_id,member_id) VALUES($1,$2,$3)",
    [source, group.id, alice.id],
  );
  assert.equal((await reader.publicMember(owner.id)).visible_share_count, 1);
  await manager.setGroupMembers(group.id, 2, [owner.id]);
  assert.equal((await reader.publicMember(owner.id)).visible_share_count, 0);
  await manager.setGroupMembers(group.id, 3, [owner.id, alice.id]);
  assert.equal((await reader.publicMember(owner.id)).visible_share_count, 1);
  const input = keyCreateSchema.parse({
    name: "Directory reader",
    scopes: ["members:read", "groups:read", "sources:read"],
    resource_policy: {
      groups: { existing_ids: [group.id], allow_create: false },
      members: { existing_ids: [] },
      sources: { existing_ids: [source], allow_create: false },
    },
    expires_in_days: 1,
  });
  const key = await new CredentialService(env, alice).createKey(
    input,
    "directory-key-create",
  );
  const kp: Principal = {
      ...alice,
      kind: "key",
      hash: await digest(key.token),
      key_id: key.key.id,
      created_at: key.key.created_at,
      scopes: input.scopes,
      policy: input.resource_policy,
    },
    keyed = new CircleService(env, kp);
  assert.equal((await keyed.publicMember(owner.id)).visible_share_count, 1);
  assert.equal((await keyed.publicMember(owner.id)).groups[0].id, group.id);
  await query(
    "UPDATE api_keys SET resource_policy=? WHERE id=?",
    "UPDATE api_keys SET resource_policy=$1 WHERE id=$2",
    [
      JSON.stringify({
        ...input.resource_policy,
        groups: { existing_ids: [], allow_create: false },
        sources: { existing_ids: [], allow_create: false },
      }),
      key.key.id,
    ],
  );
  assert.equal((await keyed.publicMember(owner.id)).visible_share_count, 0);
  assert.deepEqual((await keyed.publicMember(owner.id)).groups, []);
  await assert.rejects(keyed.members("", false, { group_id: group.id }), {
    code: "forbidden",
  });
  await query(
    "UPDATE api_keys SET scopes=? WHERE id=?",
    "UPDATE api_keys SET scopes=$1 WHERE id=$2",
    [JSON.stringify(["members:read"]), key.key.id],
  );
  assert.equal((await keyed.publicMember(owner.id)).visible_share_count, null);
  assert.deepEqual((await keyed.publicMember(owner.id)).groups, []);
  await assert.rejects(keyed.members("", false, { group_id: group.id }), {
    code: "forbidden",
  });
  await query(
    "UPDATE api_keys SET scopes=? WHERE id=?",
    "UPDATE api_keys SET scopes=$1 WHERE id=$2",
    [JSON.stringify(["profile:write"]), key.key.id],
  );
  await assert.rejects(keyed.publicMember(owner.id), { code: "forbidden" });
  await f.setStatus(owner.id, "suspended");
  await assert.rejects(reader.publicMember(owner.id), { code: "not_found" });
  await f.setStatus(alice.id, "suspended");
  await assert.rejects(reader.members(""), { code: "forbidden" });
}
