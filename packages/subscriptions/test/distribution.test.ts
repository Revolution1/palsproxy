import test from "node:test";
import assert from "node:assert/strict";
import {
  admitDistribution,
  canUseSource,
  type IpLease,
} from "../src/distribution.ts";
test("five distinct IPs admitted, sixth omitted, existing refresh extends rolling lease", () => {
  const policy = { maxIps: 5, windowHours: 6 };
  let leases: IpLease[] = [];
  for (let i = 0; i < 5; i++) {
    const result = admitDistribution(policy, leases, `ip-${i}`, 0);
    assert.equal(result.allowed, true);
    leases = result.leases;
  }
  const denied = admitDistribution(policy, leases, "ip-6", 1000);
  assert.equal(denied.allowed, false);
  assert.equal(denied.leases.length, 5);
  const refreshed = admitDistribution(policy, denied.leases, "ip-0", 1000);
  assert.equal(refreshed.allowed, true);
  const expired = admitDistribution(
    policy,
    refreshed.leases,
    "ip-6",
    6 * 3600000,
  );
  assert.equal(expired.allowed, true);
  assert.equal(expired.leases.length, 2);
  assert.equal(leases[0]!.lastIssuedAt, 0);
});
test("lower limit preserves existing leases but blocks new; duplicate keys count once", () => {
  const leases = [
    { key: "a", lastIssuedAt: 1 },
    { key: "a", lastIssuedAt: 2 },
    { key: "b", lastIssuedAt: 1 },
  ];
  assert.equal(
    admitDistribution({ maxIps: 1, windowHours: 6 }, leases, "c", 3).allowed,
    false,
  );
  assert.equal(
    admitDistribution({ maxIps: 1, windowHours: 6 }, leases, "a", 3).leases
      .length,
    2,
  );
  assert.throws(() =>
    admitDistribution({ maxIps: 0, windowHours: 6 }, [], "a", 0),
  );
});
test("owner, private, circle and group access depend only on sharing scope", () => {
  const source = {
    owner: "sam",
    sharing: "groups",
    groupIds: ["travel"],
  };
  const groups = [{ id: "travel", members: ["you"] }];
  assert.equal(canUseSource(source, "you", groups), true);
  assert.equal(canUseSource(source, "lily", groups), false);
  assert.equal(
    canUseSource({ ...source, sharing: "circle" }, "lily", groups),
    true,
  );
  assert.equal(
    canUseSource({ ...source, sharing: "private" }, "you", groups),
    false,
  );
  assert.equal(
    canUseSource({ ...source, sharing: "private" }, "sam", groups),
    true,
  );
});
