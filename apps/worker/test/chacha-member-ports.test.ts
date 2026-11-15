import test from "node:test";
import assert from "node:assert/strict";
import {
  managedNodeSettingsSchema,
  privateNodeConfigSchema,
  validShadowsocksKey,
} from "@palsproxy/contracts";
import {
  allocateNodeMembers,
  privateNodeKeys,
} from "../src/services/node-credentials.ts";
const a = "11111111-1111-4111-8111-111111111111",
  b = "22222222-2222-4222-8222-222222222222",
  c = "00000000-0000-4000-8000-000000000000";
const settings = (capacity = 2) =>
  managedNodeSettingsSchema.parse({
    protocol: "shadowsocks",
    cipher: "2022-blake3-chacha20-poly1305",
    listen: "127.0.0.1",
    port: 30000,
    listen_port_end: 30000 + capacity - 1,
    server: "node.invalid",
    server_port: 40000,
    server_port_end: 40000 + capacity - 1,
  });
const retained = (members: ReturnType<typeof allocateNodeMembers>["members"]) =>
  new Map(members.map((m) => [m.member_id, m]));

test("ChaCha allocation retains occupied slots and keys before admitting newcomers, with no pending credentials", async () => {
  const ownerFirst = allocateNodeMembers(settings(1), [a, b, c], new Map(), b);
  assert.equal(ownerFirst.members[0].member_id, b);
  assert.deepEqual(ownerFirst.pending_member_ids, [c, a]);
  const initial = allocateNodeMembers(settings(), [a, b]);
  assert.equal(initial.members.length, 2);
  assert.equal(initial.pending_member_ids, undefined);
  assert.equal(new Set(initial.members.map((m) => m.port_offset)).size, 2);
  assert.equal(new Set(initial.members.map((m) => m.password)).size, 2);
  assert(
    initial.members.every((m) =>
      validShadowsocksKey("2022-blake3-chacha20-poly1305", m.password),
    ),
  );
  assert.deepEqual(
    allocateNodeMembers(settings(), [b, a], retained(initial.members)),
    initial,
  );
  const full = allocateNodeMembers(
    settings(),
    [c, b, a],
    retained(initial.members),
  );
  assert.deepEqual(full.members, initial.members);
  assert.deepEqual(full.pending_member_ids, [c]);
  assert(!full.members.some((m) => m.member_id === c));
  assert.deepEqual(await privateNodeKeys(settings()), {});
  const widened = allocateNodeMembers(
    settings(3),
    [c, b, a],
    retained(full.members),
  );
  assert.equal(widened.members.length, 3);
  assert.equal(widened.pending_member_ids, undefined);
  for (const before of initial.members)
    assert.deepEqual(
      widened.members.find((m) => m.member_id === before.member_id),
      before,
    );
  assert.equal(widened.members.find((m) => m.member_id === c)!.port_offset, 2);
  const removed = allocateNodeMembers(
    settings(),
    [b],
    retained(initial.members),
  );
  assert.deepEqual(removed.members, [initial.members[1]]);
  const replacement = allocateNodeMembers(
    settings(),
    [c, b],
    retained(removed.members),
  );
  assert.deepEqual(
    replacement.members.find((m) => m.member_id === b),
    initial.members[1],
  );
  assert.equal(
    replacement.members.find((m) => m.member_id === c)!.port_offset,
    0,
  );
  assert.notEqual(
    replacement.members.find((m) => m.member_id === c)!.password,
    initial.members[0]!.password,
  );
  const reduced = allocateNodeMembers(
    settings(1),
    [a, b],
    retained(initial.members),
  );
  assert.deepEqual(reduced.members, [initial.members[0]]);
  assert.deepEqual(reduced.pending_member_ids, [b]);
  assert(!JSON.stringify(reduced).includes(initial.members[1]!.password));
  const returned = allocateNodeMembers(
    settings(),
    [a, b],
    retained(reduced.members),
  );
  assert.notEqual(
    returned.members.find((m) => m.member_id === b)!.password,
    initial.members[1]!.password,
  );
});

test("ChaCha private contract binds slots, capacity, desired identities and absence of a server key", () => {
  const assigned = allocateNodeMembers(settings(), [a, b, c]);
  const config = {
    node_id: a,
    machine_id: b,
    revision: 1,
    settings: settings(),
    ...assigned,
  };
  assert(privateNodeConfigSchema.safeParse(config).success);
  for (const invalid of [
    { ...config, server_key: assigned.members[0]!.password },
    { ...config, pending_member_ids: [a] },
    { ...config, pending_member_ids: [c, c] },
    {
      ...config,
      members: assigned.members.map((m) => ({ ...m, port_offset: 0 })),
    },
    {
      ...config,
      members: assigned.members.map((m) => ({ ...m, port_offset: undefined })),
    },
    {
      ...config,
      members: assigned.members.map((m) => ({ ...m, port_offset: 2 })),
    },
  ])
    assert(!privateNodeConfigSchema.safeParse(invalid).success);
  assert(
    !managedNodeSettingsSchema.safeParse({
      ...settings(),
      cipher: "aes-128-gcm",
    }).success,
  );
  assert.throws(() => allocateNodeMembers(settings(), [a, a]));
});
