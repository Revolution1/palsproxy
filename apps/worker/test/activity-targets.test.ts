import test from "node:test";
import assert from "node:assert/strict";
import { activitySchema, keyPolicySchema } from "@palsproxy/contracts";
import { circleFixture } from "./fixtures/circle.ts";
import { digest } from "../src/services/setup.ts";
import { ActivityService } from "../src/services/activity.ts";
import { RecipeRepository } from "../src/repositories/recipes.ts";
import { seal } from "../src/crypto/secrets.ts";

const sourceInput = {
  name: "Private route name",
  kind: "manual",
  nodes: [
    {
      name: "Node",
      protocol: "ss",
      server: "example.invalid",
      port: 443,
      cipher: "aes-128-gcm",
      password: "synthetic-activity-node",
    },
  ],
};
async function activity(
  f: Awaited<ReturnType<typeof circleFixture>>,
  who = "alice",
) {
  const response = await f.request("/activity", who);
  assert.equal(response.status, 200, await response.clone().text());
  return activitySchema.parse(await response.json()).items;
}

test("source targets use current sharing and live Key scopes/resource selections without leaking retired names", async (t) => {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", sourceInput)
  ).json();
  const first = (await activity(f)).find(
    (row) => row.resource_id === source.id,
  )!;
  assert.equal(first.target?.name, sourceInput.name);
  assert.equal(first.target?.kind, "source");
  await f.db
    .prepare("UPDATE sources SET name='Current route name' WHERE id=?")
    .bind(source.id)
    .run();
  assert.equal(
    (await activity(f)).find((row) => row.id === first.id)!.target?.name,
    "Current route name",
  );
  const policy = {
    ...f.policy,
    sources: { existing_ids: [source.id], allow_create: false },
  };
  const narrow = await f.createKey("alice", ["activity:read"], policy);
  assert.equal(
    (await activity(f, narrow.token)).find((row) => row.id === first.id)!
      .target,
    null,
  );
  const key = await f.createKey(
    "alice",
    ["activity:read", "sources:read"],
    policy,
  );
  assert.equal(
    (await activity(f, key.token)).find((row) => row.id === first.id)!.target
      ?.name,
    "Current route name",
  );
  const p = {
    id: f.ids.alice,
    role: "member" as const,
    kind: "key" as const,
    hash: await digest(key.token),
    created_at: 1,
    scopes: ["activity:read" as const, "sources:read" as const],
    policy: keyPolicySchema.parse(policy),
  };
  await f.db
    .prepare("UPDATE api_keys SET resource_policy=? WHERE token_hash=?")
    .bind(
      JSON.stringify({
        ...policy,
        sources: { existing_ids: [], allow_create: false },
      }),
      p.hash,
    )
    .run();
  assert.equal(
    (await new ActivityService(f.env, p).list({})).items.find(
      (row) => row.id === first.id,
    )!.target,
    null,
  );
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=?,scopes=? WHERE token_hash=?",
    )
    .bind(JSON.stringify(policy), JSON.stringify(["activity:read"]), p.hash)
    .run();
  assert.equal(
    (await new ActivityService(f.env, p).list({})).items.find(
      (row) => row.id === first.id,
    )!.target,
    null,
  );
  await f.db
    .prepare(
      "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) VALUES(?,?,'source.updated',?,?)",
    )
    .bind(crypto.randomUUID(), f.ids.bob, source.id, new Date().toISOString())
    .run();
  assert.equal((await activity(f, "bob"))[0].target, null);
  await f.db
    .prepare("UPDATE sources SET visibility='circle' WHERE id=?")
    .bind(source.id)
    .run();
  assert.equal(
    (await activity(f, "bob"))[0].target?.name,
    "Current route name",
  );
  await f.db
    .prepare("UPDATE sources SET visibility='private' WHERE id=?")
    .bind(source.id)
    .run();
  assert.equal((await activity(f, "bob"))[0].target, null);
  await f.db
    .prepare("UPDATE sources SET deleted_at=? WHERE id=?")
    .bind(new Date().toISOString(), source.id)
    .run();
  assert.equal(
    (await activity(f)).find((row) => row.id === first.id)!.target,
    null,
  );
});

test("activity targets resolve subscriptions, named links, machines and fixed readable recipe metadata in one page", async (t) => {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", sourceInput)
  ).json();
  const subscription = await (
    await f.request("/subscriptions", "alice", "POST", {
      name: "Daily routes",
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    })
  ).json();
  const linkResponse = await f.request(
    `/subscriptions/${subscription.id}/links`,
    "alice",
    "POST",
    { label: "Laptop" },
    { "If-Match": `"${subscription.revision}"` },
  );
  assert.equal(linkResponse.status, 201, await linkResponse.clone().text());
  const machine = await (
    await f.request("/machines", "alice", "POST", { name: "Home server" })
  ).json();
  const recipe = crypto.randomUUID();
  const p = {
    id: f.ids.alice,
    role: "member" as const,
    kind: "session" as const,
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 1,
  };
  await new RecipeRepository(f.db).create(p, {
    id: recipe,
    name: "Local script",
    kind: "script",
    ciphertext: await seal(
      f.env.DATA_ENCRYPTION_KEY,
      "export default () => [];",
      `recipe:${p.id}:${recipe}:1`,
    ),
  });
  const rows = await activity(f);
  assert.equal(
    rows.find((row) => row.action === "subscription.created")!.target?.id,
    subscription.id,
  );
  const link = rows.find(
    (row) => row.action === "subscription.link_created",
  )!.target!;
  assert.equal(link.kind, "subscription_link");
  assert.equal(link.name, "Laptop");
  assert.equal(link.parent_id, subscription.id);
  assert.equal(
    rows.find((row) => row.resource_id === machine.id)!.target?.name,
    "Home server",
  );
  assert.equal(
    rows.find((row) => row.resource_id === recipe)!.target?.version,
    1,
  );
  const key = await f.createKey("alice", ["activity:read"]);
  assert.equal(
    (await activity(f, key.token))
      .filter((row) =>
        [subscription.id, machine.id, recipe].includes(row.resource_id),
      )
      .every((row) => row.target === null),
    true,
  );
  assert.equal(JSON.stringify(rows).includes("synthetic-activity-node"), false);
});

test("directory and account targets preserve public-member and manager-only boundaries", async (t) => {
  const f = await circleFixture(t);
  const group = await (
    await f.request("/groups", "owner", "POST", {
      name: "Weekend pals",
    })
  ).json();
  for (const [action, id] of [
    ["group.updated", group.id],
    ["member.profile_updated", f.ids.bob],
    ["sessions.revoke_others", f.ids.alice],
    ["site.updated", "site"],
  ])
    await f.db
      .prepare(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) VALUES(?,?,?,?,?)",
      )
      .bind(
        crypto.randomUUID(),
        f.ids.alice,
        action,
        id,
        new Date().toISOString(),
      )
      .run();
  const rows = await activity(f);
  assert.equal(
    rows.find((row) => row.action === "group.updated")!.target?.name,
    "Weekend pals",
  );
  assert.equal(
    rows.find((row) => row.action === "member.profile_updated")!.target?.name,
    "bob",
  );
  assert.equal(
    rows.find((row) => row.action === "sessions.revoke_others")!.target?.kind,
    "account",
  );
  assert.equal(rows.find((row) => row.action === "site.updated")!.target, null);
  await f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(f.ids.bob)
    .run();
  await f.db
    .prepare("UPDATE member_groups SET status='archived' WHERE id=?")
    .bind(group.id)
    .run();
  const after = await activity(f);
  assert.equal(
    after.find((row) => row.action === "member.profile_updated")!.target,
    null,
  );
  assert.equal(
    after.find((row) => row.action === "group.updated")!.target,
    null,
  );
});

test("node targets use parent ownership while invitation and site targets retain management boundaries", async (t) => {
  const f = await circleFixture(t);
  const { sharedManagedSource } = await import("./fixtures/managed-record.ts");
  const machineId = await sharedManagedSource(f);
  const node = await f.db
    .prepare("SELECT id FROM node_instances WHERE machine_id=?")
    .bind(machineId)
    .first<{ id: string }>();
  const row = (await activity(f)).find(
    (event) => event.resource_id === node!.id,
  )!;
  assert.equal(row.target?.kind, "node");
  assert.equal(row.target?.parent_id, machineId);
  assert.equal(row.target?.name, "Travel node");
  const key = await f.createKey("alice", ["activity:read", "machines:read"], {
    ...f.policy,
    machines: { existing_ids: [machineId], allow_create: false },
  });
  assert.equal(
    (await activity(f, key.token)).find((event) => event.id === row.id)!.target
      ?.name,
    "Travel node",
  );
  const other = await f.createKey("alice", ["activity:read", "machines:read"], {
    ...f.policy,
    machines: { existing_ids: [], allow_create: false },
  });
  assert.equal(
    (await activity(f, other.token)).find((event) => event.id === row.id)!
      .target,
    null,
  );
  const inviteResponse = await f.request("/invitations", "owner", "POST", {
    email: "private-invite@example.invalid",
  });
  assert.equal(inviteResponse.status, 201, await inviteResponse.clone().text());
  const invite = await inviteResponse.json();
  const update = await f.request(
    "/admin/site",
    "owner",
    "PATCH",
    { site_name: "Pals circle" },
    { "If-Match": '"1"' },
  );
  assert.equal(update.status, 200);
  const owner = await activity(f, "owner");
  assert.equal(
    owner.find((event) => event.resource_id === invite.id)!.target?.kind,
    "invitation",
  );
  assert.equal(
    owner.find((event) => event.action === "site.updated")!.target?.name,
    "Pals circle",
  );
  assert.equal(
    JSON.stringify(owner).includes("private-invite@example.invalid"),
    false,
  );
  assert.equal(JSON.stringify(owner).includes(invite.url), false);
});
