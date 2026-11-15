import { GroupChangeService } from "../../src/services/group-change.ts";
import { groupCatalogStore } from "../../src/repositories/group-catalog.ts";
import { keyCreateSchema } from "@palsproxy/contracts";
import { CredentialService } from "../../src/services/credentials.ts";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { CircleService } from "../../src/services/circle.ts";
import type { Principal } from "../../src/services/principal.ts";
export async function groupCatalogContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const f = await identityDatabase(t, provider),
    env = f.env;
  env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  await initialize(
    instanceStore(env),
    {
      siteName: "Groups",
      ownerName: "Owner",
      ownerEmail: "groups@example.invalid",
    },
    "group-catalog-setup",
  );
  const auth = await AuthService.create(env),
    token = await auth.bootstrap(
      "groups@example.invalid",
      "group-catalog-long-password",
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
  const svc = new CircleService(env, p);
  const created = await Promise.all([
    svc.createGroup("Friends", "catalog-create-command"),
    svc.createGroup("Friends", "catalog-create-command"),
  ]);
  assert.deepEqual(created[0], created[1]);
  assert.deepEqual((await svc.groups("")).items, [created[0]]);
  await assert.rejects(svc.createGroup("Changed", "catalog-create-command"), {
    code: "idempotency_conflict",
  });
  assert.equal((await svc.groups(created[0].id)).items.length, 0);
  const member = new CircleService(env, { ...p, role: "member" });
  await assert.rejects(member.createGroup("Denied", "catalog-create-denied"), {
    code: "forbidden",
  });
  const input = keyCreateSchema.parse({
    name: "Group creator",
    scopes: ["groups:read", "groups:manage"],
    resource_policy: {
      groups: { existing_ids: [], allow_create: true },
      members: { existing_ids: [] },
    },
    expires_in_days: 1,
  });
  const key = await new CredentialService(env, p).createKey(
    input,
    "catalog-key-original",
  );
  const kp: Principal = {
    ...p,
    kind: "key",
    hash: await digest(key.token),
    key_id: key.key.id,
    created_at: key.key.created_at,
    scopes: input.scopes,
    policy: input.resource_policy,
  };
  const keyed = new CircleService(env, kp);
  assert.equal((await keyed.groups("")).items.length, 0);
  const group = await keyed.createGroup(
    "Key group",
    "catalog-key-group-create",
  );
  assert.equal((await keyed.groups("")).items[0].id, group.id);
  assert.deepEqual(
    await keyed.createGroup("Key group", "catalog-key-group-create"),
    group,
  );
  if (env.PG)
    await env.PG.transaction((tx) =>
      tx.query("UPDATE api_keys SET scopes=$1 WHERE id=$2", [
        JSON.stringify(["profile:write"]),
        key.key.id,
      ]),
    );
  else
    await env
      .DB!.prepare("UPDATE api_keys SET scopes=? WHERE id=?")
      .bind(JSON.stringify(["profile:write"]), key.key.id)
      .run();
  await assert.rejects(keyed.groups(""), { code: "forbidden" });
  await assert.rejects(
    keyed.createGroup("No stale scope", "catalog-key-scope-revoked"),
  );
  const target = await svc.createGroup(
    "Change lifecycle",
    "catalog-lifecycle-create",
  );
  const proposal = {
    name: "Renamed",
    status: "active" as const,
    member_ids: [p.id],
  };
  const change = new GroupChangeService(env, p);
  const preview = await change.preview(target.id, 1, proposal);
  assert.deepEqual(
    preview.added.map((m) => m.id),
    [p.id],
  );
  await svc.updateGroup(target.id, 1, {
    ...proposal,
    preview_token: preview.preview_token,
  });
  assert.deepEqual(
    (await svc.groups("")).items.find((g) => g.id === target.id)?.member_ids,
    [p.id],
  );
  await assert.rejects(
    svc.updateGroup(target.id, 1, {
      ...proposal,
      preview_token: preview.preview_token,
    }),
    { code: "revision_conflict" },
  );
  await svc.setGroupMembers(target.id, 2, []);
  const stale = await change.guard(target.id, 3, {
    ...proposal,
    preview_token: (await change.preview(target.id, 3, proposal)).preview_token,
  });
  await svc.updateGroup(target.id, 3, { name: "Concurrent", status: "active" });
  await assert.rejects(
    groupCatalogStore(env, p).changeGroup(p, target.id, 3, proposal, stale),
    { code: "revision_conflict" },
  );
  const query = async (
    sqlite: string,
    pg: string,
    args: (string | number)[],
  ) => {
    if (env.PG) await env.PG.transaction((tx) => tx.query(pg, args));
    else
      await env
        .DB!.prepare(sqlite)
        .bind(...args)
        .run();
  };
  const sourceId = crypto.randomUUID(),
    snapshotId = crypto.randomUUID(),
    sharing = JSON.stringify({
      visibility: "groups",
      groups: [{ id: target.id, member_ids: [p.id] }],
      excluded_member_ids: [],
    });
  await query(
    "INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,snapshot_id,created_at) VALUES(?,?,'Shared source','manual','groups',?,'{}',?,?)",
    "INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,snapshot_id,created_at) VALUES($1,$2,'Shared source','manual','groups',$3::jsonb,'{}',$4,$5)",
    [sourceId, p.id, sharing, snapshotId, new Date().toISOString()],
  );
  await query(
    "INSERT INTO source_group_grants(source_id,group_id,member_id) VALUES(?,?,?)",
    "INSERT INTO source_group_grants(source_id,group_id,member_id) VALUES($1,$2,$3)",
    [sourceId, target.id, p.id],
  );
  const deleteProposal = { action: "delete" as const };
  const beforeDelete = await change.preview(target.id, 4, deleteProposal);
  assert.equal(beforeDelete.sources[0].id, sourceId);
  const deleteSnapshot = await change.guard(target.id, 4, {
    ...deleteProposal,
    preview_token: beforeDelete.preview_token,
  });
  await query(
    "UPDATE sources SET name='Changed after preview' WHERE id=?",
    "UPDATE sources SET name='Changed after preview' WHERE id=$1",
    [sourceId],
  );
  await assert.rejects(
    groupCatalogStore(env, p).removeGroup(p, target.id, 4, deleteSnapshot),
    { code: "revision_conflict" },
  );
  const deletion = await change.preview(target.id, 4, { action: "delete" });
  await svc.deleteGroup(target.id, 4, {
    action: "delete",
    preview_token: deletion.preview_token,
  });
  await svc.deleteGroup(target.id, 4, {
    action: "delete",
    preview_token: deletion.preview_token,
  });
  assert(!(await svc.groups("")).items.some((g) => g.id === target.id));
  const sourceRow = env.PG
    ? await env.PG.read((tx) =>
        tx.first<{ visibility: string; sharing: unknown }>(
          "SELECT visibility,sharing FROM sources WHERE id=$1",
          [sourceId],
        ),
      )
    : await env
        .DB!.prepare("SELECT visibility,sharing FROM sources WHERE id=?")
        .bind(sourceId)
        .first<{ visibility: string; sharing: unknown }>();
  assert.equal(sourceRow?.visibility, "private");
  assert.deepEqual(
    (typeof sourceRow!.sharing === "string"
      ? JSON.parse(sourceRow!.sharing)
      : sourceRow!.sharing
    ).groups,
    [],
  );

  await assert.rejects(
    svc.createGroup("Change lifecycle", "catalog-lifecycle-create"),
    { code: "idempotency_unavailable" },
  );
  // Receipt retention must also work after its group was deleted.
  await query(
    "UPDATE operation_receipts SET expires_at=0 WHERE resource_kind='group' AND resource_id=?",
    "UPDATE operation_receipts SET expires_at=0 WHERE resource_kind='group' AND resource_id=$1",
    [target.id],
  );
  await groupCatalogStore(env, p).cleanReceipts(Math.floor(Date.now() / 1000));
  const expiredReceipt = env.PG
    ? await env.PG.read((tx) =>
        tx.first<{ response_json: string | null }>(
          "SELECT response_json FROM operation_receipts WHERE resource_kind='group' AND resource_id=$1",
          [target.id],
        ),
      )
    : await env
        .DB!.prepare(
          "SELECT response_json FROM operation_receipts WHERE resource_kind='group' AND resource_id=?",
        )
        .bind(target.id)
        .first<{ response_json: string | null }>();
  assert.ok(expiredReceipt);
  assert.equal(expiredReceipt.response_json, null);
  await query(
    "UPDATE operation_receipts SET created_at=0 WHERE resource_kind='group' AND resource_id=?",
    "UPDATE operation_receipts SET created_at=0 WHERE resource_kind='group' AND resource_id=$1",
    [target.id],
  );
  await groupCatalogStore(env, p).cleanReceipts(Math.floor(Date.now() / 1000));
  const retained = env.PG
    ? await env.PG.read((tx) =>
        tx.first(
          "SELECT id FROM operation_receipts WHERE resource_kind='group' AND resource_id=$1",
          [target.id],
        ),
      )
    : await env
        .DB!.prepare(
          "SELECT id FROM operation_receipts WHERE resource_kind='group' AND resource_id=?",
        )
        .bind(target.id)
        .first();
  assert.equal(retained, null);
  await f.setStatus(p.id, "suspended");
  await assert.rejects(svc.createGroup("Denied", "catalog-create-suspended"));
  await assert.rejects(svc.groups(""), { code: "forbidden" });
}
