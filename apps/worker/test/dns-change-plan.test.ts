import test from "node:test";
import assert from "node:assert/strict";
import { planDNSChanges } from "../src/domain/dns-change-plan.ts";
const base = {
  zone_id: "zone",
  zone_name: "example.com",
  name: "node.example.com",
  ipv4: ["192.0.2.1"],
  ipv6: [],
  ttl: 300,
  current: [],
  managed: [],
};
const address = {
  id: "record",
  name: base.name,
  type: "A",
  content: "192.0.2.1",
  ttl: 300,
  proxied: false,
  version: "provider-v1",
};
test("DNS preview preserves unchanged records and emits explicit managed-only replacements", async () => {
  const created = await planDNSChanges(base);
  assert.equal(created.state, "changes");
  assert.deepEqual(created.changes, [
    {
      action: "create",
      after: {
        name: base.name,
        type: "A",
        content: "192.0.2.1",
        ttl: 300,
        proxied: false,
      },
    },
  ]);
  assert.equal(
    (await planDNSChanges({ ...base, current: [address], managed: [address] }))
      .state,
    "unchanged",
  );
  const oldV6 = { ...address, id: "v6", type: "AAAA", content: "2001:db8::1" };
  const changed = await planDNSChanges({
    ...base,
    current: [address, oldV6],
    managed: [address, oldV6],
  });
  assert.deepEqual(changed.changes, [{ action: "delete", before: oldV6 }]);
  const proxy = await planDNSChanges({
    ...base,
    current: [{ ...address, proxied: true }],
    managed: [{ ...address, proxied: true }],
  });
  assert.equal(proxy.changes.length, 1);
  assert.equal(proxy.changes[0].action, "update");
  const mixed = await planDNSChanges({
    ...base,
    ipv4: ["192.0.2.2", "192.0.2.1"],
    current: [address],
    managed: [address],
  });
  assert.equal(mixed.changes.length, 1);
  assert.equal(mixed.changes[0].action, "create");
  const replacement = await planDNSChanges({
    ...base,
    ipv4: ["192.0.2.3"],
    current: [address],
    managed: [address],
  });
  assert.equal(replacement.changes[0].action, "update");
});
test("DNS preview never adopts foreign records or overwrites external changes", async () => {
  for (const type of ["A", "AAAA", "CNAME", "NS", "DNAME", "HTTPS", "SVCB"]) {
    const other = {
      ...address,
      type,
      content:
        type === "AAAA"
          ? "2001:db8::1"
          : type === "A"
            ? address.content
            : "other.example.com",
    };
    const plan = await planDNSChanges({ ...base, current: [other] });
    assert.equal(plan.state, "blocked");
    assert.equal(plan.conflicts[0].reason, "external_record");
    assert.deepEqual(plan.changes, []);
  }
  for (const change of [
    { version: "new" },
    { content: "192.0.2.2" },
    { ttl: 600 },
    { proxied: true },
  ]) {
    const plan = await planDNSChanges({
      ...base,
      current: [{ ...address, ...change }],
      managed: [address],
    });
    assert.equal(plan.state, "blocked");
    assert.deepEqual(plan.changes, []);
  }
  assert.equal(
    (await planDNSChanges({ ...base, managed: [address] })).conflicts[0].reason,
    "managed_record_changed",
  );
  const txt = { ...address, id: "txt", type: "TXT", content: "keep" };
  const plan = await planDNSChanges({
    ...base,
    current: [address, txt],
    managed: [address],
  });
  assert.equal(plan.state, "unchanged");
});
test("DNS preview fingerprints canonical complete snapshots and rejects zone/snapshot confusion", async () => {
  const v6 = { ...address, id: "v6", type: "AAAA", content: "2001:db8::1" };
  const input = {
    ...base,
    ipv6: ["2001:0db8:0:0:0:0:0:1"],
    current: [address, v6],
    managed: [address, v6],
  };
  const a = await planDNSChanges(input),
    b = await planDNSChanges({
      ...input,
      name: "NODE.EXAMPLE.COM",
      ipv6: ["2001:db8::1", "2001:db8::1"],
      current: [v6, address],
      managed: [v6, address],
    });
  assert.equal(a.fingerprint, b.fingerprint);
  assert.notEqual(
    a.fingerprint,
    (await planDNSChanges({ ...input, ttl: 600 })).fingerprint,
  );
  for (const name of ["notexample.com", "example.com.attacker.test"])
    assert.equal((await planDNSChanges({ ...base, name })).state, "blocked");
  for (const current of [
    [address, address],
    [{ ...address, name: "other.example.com" }],
    [{ ...address, content: "not-an-ip" }],
  ])
    assert.equal((await planDNSChanges({ ...base, current })).state, "blocked");
  await assert.rejects(() => planDNSChanges({ ...base, ipv4: [], ipv6: [] }));
  await assert.rejects(() =>
    planDNSChanges({ ...base, name: "*.example.com" }),
  );
  await assert.rejects(() => planDNSChanges({ ...base, ttl: 59 }));
});

test("deletion is explicit, owned-only, conflict checked and fingerprint bound", async () => {
  const input = {
    ...base,
    mode: "delete",
    ipv4: [],
    current: [address],
    managed: [address],
  };
  const result = await planDNSChanges(input);
  assert.equal(result.state, "changes");
  assert.deepEqual(result.changes, [{ action: "delete", before: address }]);
  assert.equal(
    (
      await planDNSChanges({
        ...input,
        current: [{ ...address, version: "external" }],
      })
    ).state,
    "blocked",
  );
  assert.equal(
    (
      await planDNSChanges({
        ...input,
        current: [address, { ...address, id: "external" }],
      })
    ).state,
    "blocked",
  );
  await assert.rejects(() => planDNSChanges({ ...input, mode: "upsert" }));
  await assert.rejects(() => planDNSChanges({ ...input, managed: [] }));
  await assert.rejects(() => planDNSChanges({ ...input, ipv4: base.ipv4 }));
});
