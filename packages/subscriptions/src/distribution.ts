/** Pure admission policy. The production adapter must normalize/HMAC trusted IPs
 * and serialize read/decide/write per account limit group. Not an online counter. */
export type DistributionPolicy = { maxIps: number; windowHours: number };
export type IpLease = { key: string; lastIssuedAt: number };
export function admitDistribution(
  policy: DistributionPolicy,
  leases: IpLease[],
  key: string,
  now: number,
) {
  if (
    !Number.isInteger(policy.maxIps) ||
    policy.maxIps < 1 ||
    !Number.isFinite(policy.windowHours) ||
    policy.windowHours <= 0 ||
    !key ||
    !Number.isFinite(now)
  )
    throw new Error("Invalid distribution policy or identity");
  const byKey = new Map<string, IpLease>();
  for (const lease of leases) {
    if (lease.lastIssuedAt > now - policy.windowHours * 3600000) {
      const previous = byKey.get(lease.key);
      if (!previous || previous.lastIssuedAt < lease.lastIssuedAt)
        byKey.set(lease.key, { ...lease });
    }
  }
  const known = byKey.has(key);
  const allowed = known || byKey.size < policy.maxIps;
  if (allowed) byKey.set(key, { key, lastIssuedAt: now });
  return {
    allowed,
    reason: allowed ? "included" : "distribution_ip_limit",
    leases: [...byKey.values()],
  };
}
export type ShareableSource = {
  owner?: string;
  sharing: string;
  groupIds?: string[];
};
export function canUseSource(
  source: ShareableSource,
  memberId: string,
  groups: { id: string; members: string[] }[],
) {
  if (source.owner === memberId) return true;
  if (source.sharing === "circle") return true;
  return (
    source.sharing === "groups" &&
    !!source.groupIds?.some((id) =>
      groups.some((g) => g.id === id && g.members.includes(memberId)),
    )
  );
}
